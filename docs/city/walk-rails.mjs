// Walkers on rails (2026-12-12). The owner: "NPC pedestrians are gliding going backwards and
// drifting into the road as well as spinning ... bring them order ... route them similarly to
// cars but along sidewalks ... constrain them to staying in the sidewalk when walking normally and
// only to the crosswalk when in road ... allow them to know a few feet ahead so they can slow down
// walk diagonally around another ped going opposite way then return to previous line".
//
// Before this a walker near you was a point -- where their day has them on their way -- with a
// dozen sideways steps added by a dozen pieces that did not know of each other (round you, the
// engine's side, a swerve, the plan's line, apart from the next one, out of a clump, short of
// their day, out of the road), and a body that chased the point. Every disagreement between those
// showed: the body turned to each wander of the point, walked backwards to it, slid to it stood
// still, or followed it off the kerb.
//
// Now a walker on their way is driven as a car is on its route (fleet.mjs Drivers). One body, one
// rule each:
//
//   - it is ON its way (the pavement line fleet.mjs paveFor laid, over the streets only at the
//     crossings on it), a distance ``d`` along it that only ever goes forward, never past where
//     their day has them; fallen behind, the day waits for them (the host holds their walk);
//   - it has a pace: its own on a clear way, eased up and down, a stand at a kerb it must wait at
//     or behind someone it cannot pass. It moves only while it walks, and its legs go at the pace
//     it moves at: no place is ever slid to;
//   - it has ONE step to a side (``side``, metres right of its way), taken forward on the diagonal
//     -- so much across for every metre along -- round someone coming the other way (each to
//     their own right), someone slower or stood in the way (the nearer way round), back onto the
//     pavement where the line itself runs in the road; and it comes back to its line after;
//   - it faces the way it moves. Round a corner of the way it turns as it walks (the corner is
//     rounded, a chamfer); only from a stand, facing well off the way it must go, does it turn on
//     the spot, stepping round, one way, once -- then walks.
//
// Pure: the host gives the point of a way (``at``), what the ground is (``ground``), who is near
// and whether a kerb is to be waited at; what it gets back is where the body is, the way it
// faces, how fast its legs go, and how far behind its day it is.

export const RAILS = {
  accel: 1.7, brake: 2.6,   // m/s2: setting off, and coming to a stand
  catch_up: 1.1,            // behind their day, this share of their pace at most
  follow_s: 0.5,            // the room to their day is closed over this long
  start_m: 0.5,             // stood, they set off once their day is this far on
  arrive_m: 0.06,           // ... and stand once it is this near
  hold_m: 1.0,              // further behind than this, their day waits for them
  min_ms: 0.5,              // walking is never slower than this (slower is a stand)
  face_m: 1.0,              // the way's heading is read over this much either side
  chamfer_m: 0.5,           // a corner of the way is rounded over this much either side
  look_m: 4.2,              // "a few feet ahead": who is seen along the way
  lane_m: 0.6,              // nearer than this across is in the way
  beside_m: 0.6,            // nearer than this along the way is beside them
  pass_m: 0.82,             // the room left across when passing
  squeeze_m: 0.5,           // ... where there is no more to be had
  behind_m: 0.95,           // the room kept behind someone who cannot be passed
  round_most_m: 1.9,        // ... or round a car's body or a wall in the way
  side_most_m: 1.3,         // the most a step to the side is
  side_rate: 0.32,          // metres across for every metre along (the diagonal)
  side_rate_close: 0.65,    // ... with someone right there
  side_rate_round: 1.1,     // ... round a car's body or a wall in the way
  side_face_most_rad: 0.9,  // ... a step more across than this is a turn of the way: faced in full
  side_face: 0.5,           // of the diagonal's angle, the share the body turns to (the rest is a step across)
  share: 0.6,               // of the room to make for one coming the other way, this body's share
  side_keep_s: 0.7,         // a step aside is kept this long after the way is clear
  road_most_m: 2.6,         // how far across the pavement is looked for where the line is in the road
  road_every_s: 0.35,       // ... and how often
  cross_mouth_m: 3,         // within this of a crossing's ends the line is in the road by right (the kerb as drawn is not the kerb as routed)
  road_on_m: 1.5,           // ... and off any crossing, stood in a roadway, they walk on this far at a time
  cross_clear_m: 0.9,       // ... and a crossing is walked off by this much before anyone stands
  cross_side_m: 0.9,        // on a crossing, no further from its line than this
  turn_per_ms: 2.6,         // ... or this for every metre a second they go, if that is more
  turn_rad_s: 3.6,          // facing follows the way walked no quicker than this
  pivot_from_rad: 1.2,      // from a stand, further off the way than this: a turn on the spot
  pivot_done_rad: 0.12,
  reverse_rad: 2.0,         // walking, the way further off their facing than this: they stop (and turn)
  pivot_rad_s: 2.6,
  turn_again_s: 3,          // after a turn on the spot, no other for this long
  pivot_step_ms: 0.7,       // the pace the legs step at, turning on the spot
  join_m: 5.0,              // a body further from its way than this is not taken onto it
  join_look_m: 90,          // ... the way looked along this far either side of where their day is
  shut_s: 3,                // stood at a wall on the way back onto their line this long: not on it (the host places them)
  join_rate: 0.55,          // the way back onto the line: metres closed for every metre walked
  stuck_road_s: 1.2,        // ... in a roadway, stood at a car's side: this long
  thin_m: 1.25,              // a wall across their line no thicker than this is gone through (a fence's corner)
  thin_s: 0.6,              // ... after standing at it this long
  wall_off_s: 6,            // ... and off them this long, walked past it, before they are taken on again
  wall_s: 3,                // stood at a wall across their own line this long: off the rails (the host walks them on)
  stuck_s: 5,               // stood behind someone who stands, with no way round: this long, then squeezed by
  hesitate_s: 3,            // at a crossing with no light: this long for a car in it, and then they go
};
export const STAND = 0, WALK = 1, TURN = 2;

const wrap = (a) => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

//: ``host``: at(walk, d) -> {x, z, through?} the point of a way ``d`` along it; ground(x, z) ->
//: 0 pavement, 1 roadway, 2 a wall, 3 a car's body.
export function createRails(host, P = RAILS) {
  const S = new Map();
  const stats = { on: 0, joined: 0, refused: 0, turns: 0, sides: 0, yields: 0, kerb_waits: 0, road_fixes: 0, squeezes: 0, wall_let_go: 0, thin_walls: 0 };
  const A = { x: 0, z: 0 }, B = { x: 0, z: 0 };
  //: The way at ``d``, its corner rounded: the point, and the way it runs (a unit vector, as walked).
  const O = { x: 0, z: 0, ux: 0, uz: -1, through: false };
  function on(w, d, dir) {
    const L = w.pave.length, c = Math.max(0.05, Math.min(P.chamfer_m, d, L - d));
    const p = host.at(w, Math.max(0, d - c)); A.x = p.x; A.z = p.z; const t0 = Boolean(p.through);
    const q = host.at(w, Math.min(L, d + c)); B.x = q.x; B.z = q.z;
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, through = t0 || Boolean(q.through);
    // (The way it runs is read over a longer stretch than the corner is rounded over: a kink of
    // a step or two in the line -- out to a kerb and back -- is walked without the body swinging
    // to each half of it.)
    const f = Math.max(c, Math.min(P.face_m, d, L - d));
    if (f > c + 0.05) { const a2 = host.at(w, Math.max(0, d - f)); A.x = a2.x; A.z = a2.z; const b2 = host.at(w, Math.min(L, d + f)); B.x = b2.x; B.z = b2.z; }
    let ux = (B.x - A.x) * dir, uz = (B.z - A.z) * dir;
    const n = Math.hypot(ux, uz);
    if (n > 1e-6) { ux /= n; uz /= n; } else { ux = O.ux; uz = O.uz; }
    O.x = mx; O.z = mz; O.ux = ux; O.uz = uz; O.through = through;
    return O;
  }
  //: Whether ``d`` is on one of the way's crossings (with ``pad`` either side).
  const crossingAt = (w, d, pad = 0) => { const list = w.pave.crossings; if (list) for (let i = 0; i < list.length; i += 1) if (d > list[i].s0 - pad && d < list[i].s1 + pad) return true; return false; };

  //: Where ``id``'s body is on its way now, if it has one on ``walk``: {d, x, z, yaw, mode, waited}.
  function peek(id, walk) { const st = S.get(id); return st && walk && st.key === walk.key && st.on ? st : null; }
  //: Where the page drew them by other means this frame (stood for a word, knocked back, in a
  //: shop): kept, so they come back onto their way from there.
  function note(id, x, z, yaw, now) {
    let st = S.get(id);
    if (!st) S.set(id, st = { key: null });
    st.on = false; st.x = x; st.z = z; st.yaw = yaw || 0; st.v = 0; st.mode = STAND; st.seen = now;
  }
  function forget(id) { S.delete(id); }
  function sweep(now, ms = 4000) { for (const [id, st] of S) if (now - st.seen > ms) S.delete(id); }

  //: One frame of ``id`` on ``w`` ({key, pave, d, dir, pace}: where their day has them). ``o``:
  //: {pace (their own, m/s), slow (0..1: the share slower a slope makes them), others (those
  //: near: {id, x, z, yaw, moving, speed}), wait (true: a kerb to be waited at), fresh (true: not
  //: drawn before -- they are put on their way as they go, not started from a stand)}.
  //: Returns the body (the same object each call for one walker), or null where they cannot be
  //: taken onto their way from where they are (the host places them as it did, and says: note).
  function step(id, w, o, dt, now) {
    const L = w.pave.length, dir = w.dir || 1;
    if (!(L > 0) || !(dt > 0)) return null;
    let st = S.get(id);
    // (Let off at a wall on this way: walked on by the host past it, then back on the rails.)
    if (st && !st.on && st.key === w.key && now < (st.offUntil || 0)) return null;
    if (!st || !st.on || st.key !== w.key) {
      // Onto this way: from where they are drawn (another way's end, a stand somewhere), at the
      // point of it nearest them -- behind their day (they walk on to it) or ahead of it (they
      // stand till it comes) -- and never from more than join_m off it.
      const from = st && st.x !== undefined && now - st.seen < 1500 ? st : null;
      // (Not drawn before: put on their way as they go, the usual room behind their day.)
      let d0 = clamp(w.d - (from ? 0 : dir * (o.pace || 1.35) * P.follow_s), 0, L), ox = 0, oz = 0;
      if (from) {
        let best = Infinity;
        const tryAt = (d) => { const q = on(w, d, dir), m = Math.hypot(from.x - q.x, from.z - q.z); if (m < best - 1e-6) { best = m; d0 = d; ox = from.x - q.x; oz = from.z - q.z; } };
        tryAt(clamp(w.d, 0, L));
        if (best > 0.3) {
          const lo = Math.max(0, w.d - P.join_look_m), hi = Math.min(L, w.d + P.join_look_m);
          for (let d = lo; d <= hi; d += 1.5) tryAt(d);
          const mid = d0;
          for (let d = Math.max(0, mid - 1.5); d <= Math.min(L, mid + 1.5); d += 0.25) tryAt(d);
        }
        if (best > P.join_m) { stats.refused += 1; if (st) st.on = false; return null; }
      }
      const q = on(w, d0, dir);
      const yaw = from ? from.yaw : Math.atan2(-q.ux, -q.uz);
      st = { key: w.key, on: true, d: d0, dir, v: from || !o.fresh ? (from && from.on ? from.v || 0 : 0) : Math.min(o.pace, w.pace || o.pace), side: 0, want: 0, wantFor: null, wantDir: 0, clearAt: 0, bias: 0, biasAt: 0,
        ox, oz, x: q.x + ox, z: q.z + oz, yaw, mode: STAND, turnDir: 0, waited: 0, seen: now, speed: 0, moving: false, behind: 0, through: false, why: null, w: { key: w.key, pave: w.pave, d: d0, dir, pace: w.pace, round: w.round, a0: w.a0, a1: w.a1, reach: w.reach } };
      if (st.v > P.min_ms && Math.abs(wrap(Math.atan2(-q.ux, -q.uz) - yaw)) < P.pivot_from_rad) st.mode = WALK; else st.v = 0;
      S.set(id, st); stats.joined += 1;
    }
    st.seen = now; st.dir = dir;
    const pace = Math.max(P.min_ms, (o.pace || 1.35) * (1 - (o.slow || 0)));
    // How far on their day is. (Behind them -- held back there, a round turned for home: they
    // stand until it is ahead again; far behind, they are taken onto the way again from here.)
    let gap = (w.d - st.d) * dir;
    // Nobody stands in a roadway: on a crossing they walk on to its far kerb whatever their day
    // says (held back behind them, turned for home), and wait for it there.
    { const list = w.pave.crossings;
      if (list) for (let i = 0; i < list.length; i += 1) { const cr = list[i]; if (st.d > cr.s0 - 0.2 && st.d < cr.s1 + 0.2) { gap = Math.max(gap, (dir > 0 ? cr.s1 - st.d : st.d - cr.s0) + P.cross_clear_m); break; } }
      // (... and anywhere else the roadway is under them -- a way with no pavement, a kerb drawn
      // short of where the crossing was reckoned to end: on, until it is not.)
      if (gap < P.road_on_m && st.d > 0.5 && st.d < L - 0.5 && host.ground(st.x, st.z) === 1) gap = P.road_on_m; }
    const here = on(w, st.d, dir);
    const hx = here.ux, hz = here.uz;
    const rx = -hz, rz = hx;                          // right of the way
    const fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);
    const onCross = crossingAt(w, st.d, 0.3);
    // ---- who is a few feet ahead -----------------------------------------------------------------
    // The nearest one in the way decides. A step ``S`` (metres right of the way) that passes them:
    // they are ``lat`` to the right of this body now, so with them on its left it needs
    // S >= side + lat + pass, with them on its right S <= side + lat - pass.
    let cap = Infinity, want = null, wantFor = null, wantDir = 0, why = null, close = false, shut = false;
    const list = o.others;
    if (list && st.mode !== TURN && !here.through) {
      let nearest = Infinity;
      for (let i = 0; i < list.length; i += 1) {
        const q = list[i];
        if (q.id === id || q.down || q.indoors || q.through) continue;
        const dx = q.x - st.x, dz = q.z - st.z, fwd = dx * hx + dz * hz;
        if (!(fwd >= 0.15) || fwd > P.look_m || fwd >= nearest) continue;
        const lat = dx * rx + dz * rz;
        const mine = st.wantFor === q.id;
        // (In the way: nearer across than a body's room -- or, a step already being made for them,
        // until it leaves the whole room to pass.)
        if (Math.abs(lat) >= (mine ? P.pass_m + 0.1 : P.lane_m)) continue;
        const qv = q.moving ? (q.speed || 1.3) : 0, qh = (-Math.sin(q.yaw || 0) * hx - Math.cos(q.yaw || 0) * hz) * qv;   // their pace along this way
        const oncoming = qh < -0.25, stood = qv < 0.2;
        // (Going the same way as fast or faster: not in the way -- unless right on their heels.)
        if (!oncoming && !stood && Math.max(st.v, pace * 0.7) - qh < 0.12 && !(fwd < P.behind_m && Math.abs(lat) < P.lane_m)) continue;
        nearest = fwd;
        // Which way round. Coming the other way: each to their own right -- or, where they are
        // already well to the right, each on to their own left (both see the same, so the two
        // agree without a word). Stood there or slower: the nearer way round. Once chosen, kept.
        const first = mine && st.wantDir ? st.wantDir : oncoming ? (lat > 0.35 ? -1 : 1) : lat >= 0 ? -1 : 1;
        let S = null, sd = 0;
        for (let t = 0; t < 2 && S === null; t += 1) {
          const sg = t === 0 ? first : -first;
          if (mine && st.wantDir && t === 1 && fwd < 1.5) break;   // (no change of mind right on top of them)
          // (Of one coming the other way a little over half the room is this body's to make: the
          // other makes theirs. Whatever they do not make is still wanted as they come nearer.)
          let cand = st.side + (lat + sg * P.pass_m) * (oncoming && fwd > 1.6 ? P.share : 1);
          // (A step being made for this one is not taken back while they are still ahead.)
          if (mine && sg === st.wantDir && (st.want - cand) * sg > 0) cand = st.want;
          const all = cand + st.bias;
          if (Math.abs(cand) > P.side_most_m || (onCross && Math.abs(all) > P.cross_side_m)) continue;
          // (Room there: the ground a step on at that line is pavement -- or the crossing they are on.)
          const far = Math.min(fwd, 1.2), g = host.ground(here.x + rx * all + hx * far, here.z + rz * all + hz * far);
          if (g >= 2 || (g === 1 && !onCross)) continue;
          S = cand; sd = sg;
        }
        if (S !== null) { want = S; wantFor = q.id; wantDir = sd; close = fwd < 1.6; why = null; cap = Infinity; shut = false; }
        else { want = null; shut = true; }
        // Right on them, and not yet clear across: slowly (the step is finished at a stroll); with
        // no way round: behind one going the same way at their pace, stood behind one who stands,
        // and two face to face squeeze by -- the one whose name comes first going on.
        if (Math.abs(lat) < P.lane_m) {
          const room = fwd - P.behind_m;
          if (S !== null) { if (fwd < 1.0) cap = Math.max(P.min_ms, Math.max(0, qh)); }
          else if (oncoming) { if (Math.abs(lat) >= P.squeeze_m || String(id) < String(q.id)) { cap = P.min_ms; stats.squeezes += 1; } else { cap = Math.max(0, room) / 0.6; why = "letting them by"; } }
          // (Someone stood in the way with no room round them is waited for a while, then squeezed by.)
          else if (stood) { if (now < (st.pushOn || 0)) cap = P.min_ms; else { cap = Math.max(0, room) / 0.6; why = "waiting for the way to clear"; } }
          else { cap = Math.max(0, qh) + Math.max(0, room) / 0.8; why = "behind someone"; }
        }
      }
    }
    // (Nobody stops on a crossing for someone on foot: there they go on, slowly, and squeeze by.)
    if (onCross && cap < P.min_ms) { cap = P.min_ms; why = null; }
    if (want !== null) { if (st.wantFor !== wantFor) stats.sides += 1; st.want = want; st.wantFor = wantFor; st.wantDir = wantDir; st.clearAt = now + P.side_keep_s * 1000; }
    else if (!shut && st.want !== 0 && now >= st.clearAt) { st.want = 0; st.wantFor = null; st.wantDir = 0; }
    // ---- on the pavement: where the line itself is in a roadway (off any crossing), the nearest
    // pavement across from it is walked instead -----------------------------------------------------
    if (now >= st.biasAt) {
      st.biasAt = now + P.road_every_s * 1000 * (0.8 + ((st.d * 7) % 1) * 0.4);
      let bias = 0;
      if (!crossingAt(w, st.d, P.cross_mouth_m) && !here.through && host.ground(here.x, here.z) === 1) {
        bias = st.biasWant || 0;
        if (!bias || host.ground(here.x + rx * bias, here.z + rz * bias) !== 0) {
          bias = 0;
          for (let k = 1; k * 0.3 <= P.road_most_m && !bias; k += 1) for (const sg of [1, -1]) if (host.ground(here.x + rx * sg * k * 0.3, here.z + rz * sg * k * 0.3) === 0) { bias = sg * (k * 0.3 + 0.25); break; }
          if (bias) stats.road_fixes += 1;
        }
      }
      st.biasWant = bias;
    }
    // ---- a car's body or a wall a step or two ahead on the line taken: round it, the nearer way
    // that is clear, begun before they get there (a car stood over a crossing is walked round by
    // its nose or its tail; nobody stands in the road waiting for the car that is waiting for them).
    if (now >= (st.lookAt || 0) && st.mode !== TURN && !here.through) {
      st.lookAt = now + P.road_every_s * 1000;
      const lat0 = st.side + st.bias;
      for (const far of [1.1, 2.0, 3.0]) {
        if (host.ground(here.x + rx * lat0 + hx * far + st.ox, here.z + rz * lat0 + hz * far + st.oz) < 2) continue;
        for (let k = 1; k <= 3; k += 1) {
          let found = 0;
          for (const sg of [1, -1]) {
            const t = lat0 + sg * k * 0.6, g = host.ground(here.x + rx * t + hx * far + st.ox, here.z + rz * t + hz * far + st.oz);
            if (g >= 2 || (g === 1 && !onCross) || Math.abs(st.side + sg * k * 0.6) > P.round_most_m) continue;
            found = sg * k * 0.6; break;
          }
          if (found) { want = st.side + found; wantFor = "!way"; wantDir = Math.sign(found); break; }
        }
        break;
      }
      // (Not back to their line while what they went round is still beside it or just ahead on it.)
      if (want === null && st.wantFor === "!way") {
        for (const far of [0, 0.7, 1.4]) if (host.ground(here.x + rx * st.bias + hx * far + st.ox, here.z + rz * st.bias + hz * far + st.oz) >= 2) { st.clearAt = now + P.road_every_s * 1000 + 400; break; }
      }
      // (Kept while it is still there ahead, and a moment after: not let go of half way round.)
      if (want !== null && wantFor === "!way") { if (st.wantFor !== "!way" || (want - st.want) * wantDir > 0) st.want = want; st.wantFor = wantFor; st.wantDir = wantDir; st.clearAt = now + 1200; want = null; }
    }
    // ---- the pace --------------------------------------------------------------------------------
    const waiting = Boolean(o.wait);
    let target;
    if (waiting) { target = 0; why = "waiting to cross"; }
    else if (gap <= P.arrive_m) target = 0;
    else target = Math.min(pace * (gap > pace * P.follow_s * 1.3 ? P.catch_up : 1), Math.max(P.min_ms, gap / P.follow_s), cap);
    if (st.mode === STAND) {
      st.v = 0;
      if (waiting) { if (!st.waited) stats.kerb_waits += 1; st.waited += dt; }
      else if (gap > P.start_m && target >= P.min_ms * 0.9) {
        st.waited = 0;
        // Facing well off the way they must go: turned on the spot first, stepping round, one way.
        const wantYaw = Math.atan2(-hx, -hz), off = wrap(wantYaw - st.yaw);
        // (One turn, then the walk: not turned again within a few seconds unless the way is well on.)
        if (Math.abs(off) > P.pivot_from_rad) { if (now - (st.turnedAt || -1e9) > P.turn_again_s * 1000 || gap > 3) { st.mode = TURN; st.turnDir = off >= 0 ? 1 : -1; stats.turns += 1; } }
        else st.mode = WALK;
      } else if (cap < P.min_ms && why) {
        stats.yields += dt;
        st.stuck = (st.stuck || 0) + dt;
        if (st.stuck > P.stuck_s) { st.stuck = 0; st.pushOn = now + 4000; }
      }
    }
    let moved = 0;
    if (st.mode === TURN) {
      const wantYaw = Math.atan2(-hx, -hz);
      let off = wrap(wantYaw - st.yaw);
      // (The same way round all the way: a way dead behind does not have them swing left, then right.)
      if (Math.sign(off) !== st.turnDir && Math.abs(off) > 2.4) off = st.turnDir * (2 * Math.PI - Math.abs(off));
      const turn = clamp(off, -P.pivot_rad_s * dt, P.pivot_rad_s * dt);
      st.yaw = wrap(st.yaw + turn);
      st.v = 0;
      if (Math.abs(wrap(wantYaw - st.yaw)) < P.pivot_done_rad) { st.mode = waiting || gap <= P.arrive_m ? STAND : WALK; st.turnDir = 0; st.turnedAt = now; }
    } else if (st.mode === WALK) {
      // (The way turned back under them -- a round turned for home: stood, then the turn on the spot.)
      if (Math.abs(wrap(Math.atan2(-hx, -hz) - st.yaw)) > P.reverse_rad) { target = 0; st.v = 0; }
      if (target < P.min_ms * 0.9) target = 0;
      st.v = st.v > target ? Math.max(target, st.v - P.brake * dt) : Math.min(target, st.v + P.accel * dt);
      // (Setting off is a step at once, and coming to a stand ends at a step's pace: a body is
      // never moved slower than legs go.)
      if (target > 0 && st.v < P.min_ms) st.v = P.min_ms;
      if (target === 0 && st.v < P.min_ms * 0.85) { st.v = 0; st.mode = STAND; }
      else moved = Math.min(st.v * dt, Math.max(0, gap));
    }
    // ---- the step: along, and so much across for it ---------------------------------------------
    if (moved > 0) {
      const d1 = clamp(st.d + dir * moved, 0, L);
      const most = st.wantFor === "!way" ? P.round_most_m : P.side_most_m, wantSide = clamp(st.want, -most, most);
      const across = (st.wantFor === "!way" ? P.side_rate_round : close ? P.side_rate_close : P.side_rate) * moved;
      const side0 = st.side, bias0 = st.bias;
      let ds = clamp(wantSide - st.side, -across, across), db = clamp((st.biasWant || 0) - st.bias, -across, across);
      // (Never across into whoever is right beside them, level or half a step off: they are no longer
      // ahead, and a step round the next one along took this body back into the one it was passing.)
      if (list && ds + db && !here.through) for (const n of list) {
        if (n.id === id || n.down || n.indoors || n.through) continue;
        const dx = n.x - st.x, dz = n.z - st.z, lat = dx * rx + dz * rz;
        if (Math.abs(dx * hx + dz * hz) < P.beside_m && Math.abs(lat) < P.lane_m && lat * (ds + db) > 0) { ds = 0; db = 0; break; }
      }
      st.side += ds;
      st.bias += db;
      // (Back onto the line from where they joined it: closed as they walk, never slid.)
      const om = Math.hypot(st.ox, st.oz);
      if (om > 1e-4) { const k = Math.max(0, 1 - (P.join_rate * moved) / om); st.ox *= k; st.oz *= k; }
      const nx0 = st.x, nz0 = st.z;
      const q = on(w, d1, dir);
      let lat = st.side + st.bias, nx = q.x - q.uz * lat + st.ox, nz = q.z + q.ux * lat + st.oz;
      // Never into a wall or a car's side: stood short of it (the way goes on when it is clear).
      // (Through a thin wall across their own line -- a fence's corner, a building's edge the way
      // was drawn over -- once found: on through it to its far side, ``thruTo`` along. docs/133.)
      const thru = st.thruTo !== undefined && (st.thruTo - d1) * dir > -0.05;
      if (st.thruTo !== undefined && !thru) st.thruTo = undefined;
      let gk = q.through || thru ? 0 : host.ground(nx, nz);
      // (A step to a side that would take them off the sidewalk into the street -- it was clear where
      // it was chosen, and the curb has come in since: back toward their line, where that is on the sidewalk. docs/226.)
      if (gk === 1 && Math.abs(st.side) > 0.05 && !crossingAt(w, d1, 0) && host.ground(q.x - q.uz * st.bias + st.ox, q.z + q.ux * st.bias + st.oz) === 0) {
        st.side = side0 - Math.sign(side0) * Math.min(Math.abs(side0), P.side_rate_round * moved);
        if (Math.sign(st.want) === Math.sign(side0)) st.want = st.side;
        lat = st.side + st.bias; nx = q.x - q.uz * lat + st.ox; nz = q.z + q.ux * lat + st.oz; gk = host.ground(nx, nz);
      }
      if (gk >= 2 && (gk === 2 || now >= (st.pushOn || 0)) && host.ground(nx0, nz0) < 2) {
        st.v = 0; st.mode = STAND; moved = 0; why = "waiting for the way to clear"; st.side = side0; st.bias = bias0;
        // (Not for long, and in a roadway hardly at all: then on past it -- the car that stands
        // there is as like as not waiting for them.)
        st.stuck = (st.stuck || 0) + dt;
        if (gk === 3 && st.stuck > (onCross || host.ground(nx0, nz0) === 1 ? P.stuck_road_s : P.stuck_s)) { st.stuck = 0; st.pushOn = now + 4000; }
        // (A wall between them and their line, on the way back onto it: that way is no way.)
        if (om > 0.5 && (st.shutAt = st.shutAt || now) && now - st.shutAt > P.shut_s * 1000) { st.on = false; st.shutAt = 0; stats.refused += 1; return null; }
        // (A wall across their line itself -- the way drawn through a fence's corner or a
        // building's edge -- with nothing coming to clear it: not stood there for ever (the owner,
        // 2026-12-14: people "randomly glitching and being still"; measured 17-40 s stood "waiting
        // for the way to clear" at a wall). Off the rails, their walk goes on from where they are.)
        if (gk === 2 && globalThis.__kerbsideWallLetGo !== false) {
          st.wallStuck = (st.wallStuck || 0) + dt;
          // A wall no thicker than ``thin_m`` along their line, with their way clear beyond it:
          // through it, after a moment (``thin_s``) -- let off the rails at it, the host could not
          // walk them through it either (the close lock keeps everyone out of buildings), and they
          // stood, or went to and fro between the rails and the lock (the owner, 2026-12-15: one
          // would "stop and pace back and forth for a while before continuing on").
          if (st.wallStuck > P.thin_s && st.thruTo === undefined) {
            for (let k = 0.25; k <= P.thin_m; k += 0.25) {
              const dk = clamp(d1 + dir * k, 0, L);
              const qk = on(w, dk, dir), ok = qk.through || host.ground(qk.x - qk.uz * lat, qk.z + qk.ux * lat) < 2;
              if (ok) { st.thruTo = clamp(dk + dir * 0.3, 0, L); st.wallStuck = 0; stats.thin_walls += 1; break; }
              if (dk === 0 || dk === L) break;
            }
            if (st.thruTo !== undefined) { st.mode = WALK; why = null; }
          }
          if (st.thruTo === undefined && st.wallStuck > P.wall_s) { st.on = false; st.wallStuck = 0; st.offUntil = now + P.wall_off_s * 1000; stats.refused += 1; stats.wall_let_go += 1; return null; }
        }
      }
      else {
        st.shutAt = 0; st.wallStuck = 0;
        st.d = d1; st.x = nx; st.z = nz; st.through = q.through || thru;
        const mx = nx - nx0, mz = nz - nz0, mm = Math.hypot(mx, mz);
        if (mm > 1e-5) {
          // Facing the way walked, turned no quicker than a body turns -- the way's own turns in
          // full, a step across only in part (people step to a side without swinging round to it).
          const wayYaw = Math.atan2(-q.ux, -q.uz), goes = Math.atan2(-mx, -mz), across = wrap(goes - wayYaw);
          const off = wrap((Math.abs(across) <= P.side_face_most_rad ? wayYaw + across * P.side_face : goes) - st.yaw);
          // (The quicker they go the quicker they come round: a corner is the same arc at any pace.)
          const rate = Math.max(P.turn_rad_s, P.turn_per_ms * st.v) * dt;
          st.yaw = wrap(st.yaw + clamp(off, -rate, rate));
        }
        st.speed = Math.max(mm / dt, P.min_ms);
      }
    }
    if (moved <= 0) st.speed = st.mode === TURN ? P.pivot_step_ms : 0;
    st.moving = st.mode !== STAND && st.speed > 0.05;
    gap = (w.d - st.d) * dir;
    st.behind = gap; st.why = st.mode === STAND ? why : null;
    st.w.d = st.d; st.w.dir = dir; st.w.pace = w.pace;
    stats.on += 1;
    return st;
  }
  return { step, peek, note, forget, sweep, stats, get size() { return S.size; } };
}
