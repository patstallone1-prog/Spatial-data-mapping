// The last word on where everyone near you is drawn: nothing passes through anything
// (2026-12-10, the owner: "overlap ... should not even be able to happen with the physics engine
// and npc npc collision system").
//
// Everyone's place comes first from their day (fleet.mjs: deterministic, the same on every
// machine), then from the steering on top of it (stride.mjs, npc-engine.mjs, Drivers). Those try
// not to meet; this pass makes sure, once a frame, after all of them, that what is drawn obeys:
//
//   1. no two vehicles (cars, vans, buses, bicycles) overlap: a parked one that shares another's
//      space is set along its kerb to the next free length; a car driven into another's space is
//      held back behind it, and let go at a car's pace, not jumped forward when the way clears;
//   2. nobody stands inside a vehicle's body: stepped out to its nearer side;
//   3. nobody out of doors is inside a building: stepped out to the nearest open ground;
//   4. nobody stands still on a roadway: walked to the nearest pavement at a walk (not put there);
//   5. no two people stand in one another: pushed apart to a body's width, never into a wall, a
//      car or the road.
//
// It also looks ahead (``ahead``): each walker near you a second and a half on at their pace, and
// where two would meet, the one that would get there later waits a moment (the host holds their
// walk: their day goes on from where they waited -- they are not put back). What each frame had
// to set right is counted (``stats``): how often the plans alone would have had two things in
// one place -- the measure of how much of the crowd could be run elsewhere (docs/117).
//
// Pure: the host passes its lists and its tests of the ground; nothing here touches the page.

export const SOLID = {
  person_r: 0.22,         // a body's half-width (m)
  gap_m: 0.44,            // two people's centres at least this far apart
  car_pad_m: 0.15,        // round a vehicle's body, for someone standing by it
  car_gap_m: 0.2,         // between two vehicles' bodies, at the least
  bike: [0.65, 1.8],      // a bicycle's width and length (m)
  release_ms: 3,          // a car held back is let go at this pace (m/s)
  hop_most_m: 2.6,        // a car is set back a queue's room behind another only where that is no further than this
  brush_s: 1.5,           // ... unless the two are still in one another after this long
  hop_clear_m: 1.6,       // ... and never further than this in a frame at all: past it, it stays and is held (a brush, not a hop)
  probe_m: 1.0,           // one held behind something stays held while that is within this of its nose
  in_way_s: 0.6,          // ... for this long
  in_way_m: 0.45,         // a parked car is "in the way" of the traffic only where it is this far into a moving car's space
  queue_m: 1.8,           // a car held back behind one going its way is left this much room (m), not its bumper
  parked_skin_m: 0.18,    // a parked car's box is this much smaller to a car under way: a mirror's width is not "in its space"
  walk_off_ms: 1.3,       // someone stood in the road walks to the pavement at this pace
  still_s: 0.5,           // stood this long on a roadway before they are walked off it
  out_r: [0.25, 0.5, 0.8, 1.2, 1.7, 2.3, 3, 4, 5.5],   // rings searched for open ground (m)
  ahead_s: 1.5, ahead_step_s: 0.25, ahead_gap_m: 0.55,  // the look-ahead
  rounds: 8,
  road_keep: true,        // vehicles under way kept on the carriageway as drawn
  road_inset_m: 0.25,     // the body's corners tested this far in from its edges
  road_step_m: 0.1, road_most_m: 3.5, road_release_ms: 0.8, road_ends_m: 12,
};

//: Rings searched for the pavement from someone stood in a roadway (a wide street's middle is 6 m
//: and more from either kerb).
const ROAD_OUT_R = [0.5, 1, 1.6, 2.4, 3.3, 4.4, 5.6, 7, 8.6, 10.4, 12.4];
const CORNERS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const hashOf = (s) => { let h = 2166136261; const t = String(s); for (let i = 0; i < t.length; i += 1) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

//: A vehicle's box: {x, z, fx, fz (its forward), hl, hw}.
export function boxOf(v, dims, pad = 0) {
  const [w, l] = v.bike || v.model === "bike" ? SOLID.bike : [(dims[v.model] || dims.sedan || [1.85, 1.5, 4.6])[0], (dims[v.model] || dims.sedan || [1.85, 1.5, 4.6])[2]];
  return { x: v.x, z: v.z, fx: -Math.sin(v.yaw || 0), fz: -Math.cos(v.yaw || 0), hl: l / 2 + pad, hw: w / 2 + pad };
}
//: Whether two boxes overlap (separating axes).
export function boxesMeet(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  // (Further apart than their corners reach: no need to look closer.)
  const r = Math.hypot(a.hl, a.hw) + Math.hypot(b.hl, b.hw);
  if (dx * dx + dz * dz >= r * r) return false;
  for (const [ax, az] of [[a.fx, a.fz], [a.fz, -a.fx], [b.fx, b.fz], [b.fz, -b.fx]]) {
    const ra = a.hl * Math.abs(a.fx * ax + a.fz * az) + a.hw * Math.abs(a.fz * ax - a.fx * az);
    const rb = b.hl * Math.abs(b.fx * ax + b.fz * az) + b.hw * Math.abs(b.fz * ax - b.fx * az);
    if (Math.abs(dx * ax + dz * az) >= ra + rb) return false;
  }
  return true;
}
//: Where (x, z) is in box ``b``'s frame: {u along, v across}.
const local = (b, x, z) => { const dx = x - b.x, dz = z - b.z; return { u: dx * b.fx + dz * b.fz, v: dx * b.fz - dz * b.fx }; };
const inBox = (b, x, z) => { const q = local(b, x, z); return Math.abs(q.u) < b.hl && Math.abs(q.v) < b.hw; };

//: The nearest place to (x, z) that ``ok`` takes, on rings out to the last of SOLID.out_r; null if none.
export function nearestOpen(x, z, ok, rings = SOLID.out_r, dirs = 16) {
  for (const r of rings) {
    let best = null, bd = Infinity;
    for (let k = 0; k < dirs; k += 1) {
      const a = (k / dirs) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!ok(px, pz)) continue;
      const d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; best = { x: px, z: pz }; }
    }
    if (best) return best;
  }
  return null;
}

//: A 2-D bucket grid of things with x, z.
function grid(list, cell) {
  const m = new Map();
  for (const e of list) { const k = Math.floor(e.x / cell) * 73856093 ^ Math.floor(e.z / cell) * 19349663; let c = m.get(k); if (!c) m.set(k, c = []); c.push(e); }
  return {
    near(x, z, out) {
      out.length = 0;
      const i0 = Math.floor(x / cell), j0 = Math.floor(z / cell);
      for (let i = i0 - 1; i <= i0 + 1; i += 1) for (let j = j0 - 1; j <= j0 + 1; j += 1) { const c = m.get(i * 73856093 ^ j * 19349663); if (c) for (const e of c) out.push(e); }
      return out;
    },
  };
}

export function createSolid(opts = {}) {
  const S = { ...SOLID, ...opts };
  const held = new Map();      // vehicle id -> how far it is held back along its way (m)
  const walkOff = new Map();   // person id -> {dx, dz, still (s on the road), tx, tz}
  const lastAt = new Map();    // person id -> {x, z} last frame (to tell who is standing)
  const roadShift = new Map();  // vehicle id -> metres set sideways onto the road last frame
  const stats = { hold_by: {}, car_brush: 0, car_road: 0, road_unresolved: 0, frames: 0, agents: 0, car_car: 0, car_parked: 0, ped_car: 0, ped_wall: 0, ped_road: 0, ped_ped: 0, ahead_pairs: 0, ahead_yields: 0, unresolved: 0 };
  const tmp = [], tmp2 = [], tmp3 = [];
  const boxMap = new Map(), padMap = new Map();
  const parkedAt = new Map();  // parked car id -> {bx, bz (where its day put it), dx, dz (where it was set), none (no room found)}
  //: What the last frame set right and saw coming, for the look-ahead grid (lookahead-grid.mjs):
  //: fixes [{kind, x, z}], pairs [{a: {x, z}, b: {x, z}, t, waiter}].
  //: ``inWay``: what stood in a car's way this frame that was not itself under way (a parked car
  //: out in the lane, one left standing): the traffic's rules are told of it (view.mjs), so a
  //: driver stops short of it and goes round, not into it frame after frame.
  //: ``blocked``: [id, by, id, by, ...] -- each car this pass held back this frame, or would have
  //: to again if it rolled on (``limits``: who each was held behind, looked at again each frame a
  //: step ahead of it). The rules hold those where they are (fleet.mjs Drivers.holdDrawn): held
  //: back and then driven forward into the same thing next frame, a car shook where it stood.
  const log = { fixes: [], pairs: [], inWay: [], blocked: [] };
  const limits = new Map(), byId = new Map(), brushed = new Map(), touching = new Map();
  let clock = 0;
  const fix = (kind, o) => { if (log.fixes.length < 400) log.fixes.push({ kind, x: o.x, z: o.z }); };

  //: ``people`` [{id, x, z, yaw, moving, indoors, through, down, ride, kerbWait, walk}], ``vehicles``
  //: [{id, x, z, yaw, model, moving, parked, speed}] (bicycles among them with model "bike"),
  //: ``dims`` VEHICLE_DIMS (a vehicle or person marked ``fixed`` -- yours, you -- is never moved); ``wallAt(x, z)``, ``roadAt(x, z)``; ``hold(entry, dt)`` makes someone wait.
  function settle({ people, vehicles, dims, wallAt = () => false, roadAt = () => false, hold = null, dt = 1 / 30, focus = null, reach = 140, behind = null }) {
    //: Car ``v`` held ``m`` metres back: along its own way where the host knows it (``behind``),
    //: else straight back from where it faces.
    const holdBack = (v, m, out) => {
      const p = behind && m > 0 ? behind(v, m) : null;
      if (p) { out.x = p.x; out.z = p.z; out.yaw = p.yaw; } else { out.x = v._bx + Math.sin(v._byaw || 0) * m; out.z = v._bz + Math.cos(v._byaw || 0) * m; out.yaw = v._byaw; }
      return out;
    };
    const HB = { x: 0, z: 0, yaw: 0 };
    stats.frames += 1; clock += dt;
    if (brushed.size > 400) brushed.clear();
    if (touching.size > 600) touching.clear();
    log.fixes.length = 0; log.pairs.length = 0; log.inWay.length = 0; log.blocked.length = 0;
    const near = (o) => !focus || (Math.abs(o.x - focus.x) < reach && Math.abs(o.z - focus.z) < reach);
    const cars = vehicles.filter((v) => Number.isFinite(v.x) && near(v) && !v.towed);
    const folk = people.filter((p) => Number.isFinite(p.x) && near(p) && !p.indoors && !p.through && !p.down && !p.ride && !p.carried && !p.inCar);
    stats.agents += cars.length + folk.length;
    // (Some entries are kept from frame to frame -- the far ones, placed now and then: what this
    // pass added to them last time is taken off first, so nothing is added twice.)
    for (const o of [...cars, ...folk]) { if (o.fixed) { o._bx = o.x; o._bz = o.z; o._byaw = o.yaw; continue; } if (o._solid) { o.x -= o._solid.ox; o.z -= o._solid.oz; if (o._solid.oyaw) o.yaw -= o._solid.oyaw; } o._bx = o.x; o._bz = o.z; o._byaw = o.yaw; }

    // 1. Vehicles: none in another's space.
    const boxes = boxMap; boxes.clear();
    for (const v of cars) {
      // (A car held back last frame is drawn where it was held, let go at a car's pace.)
      const h = held.get(v.id);
      v._held = 0;
      // (One moved by its own rules now is where they have it: held as it was before, it was looked for metres from where it stood.)
      if (h && v.fixed) held.delete(v.id);
      else if (h) { const left = Math.max(0, h - S.release_ms * dt); if (left > 0.01) { held.set(v.id, left); v._held = left; holdBack(v, left, HB); v.x = HB.x; v.z = HB.z; v.yaw = HB.yaw; } else held.delete(v.id); }
      // (A parked car set along its kerb before, and not moved since: where it was set.)
      if (v.parked) { const c = parkedAt.get(v.id); if (c && Math.abs(c.bx - v.x) < 0.01 && Math.abs(c.bz - v.z) < 0.01) { v.x += c.dx; v.z += c.dz; v._cached = true; } else { v._cached = false; if (c) parkedAt.delete(v.id); } }
      boxes.set(v.id, boxOf(v, dims, S.car_gap_m / 2));
    }
    // (Round after round: a car set back behind another may now be in the way of a third.)
    let vg = null;
    const TB = { x: 0, z: 0, fx: 0, fz: 0, hl: 0, hw: 0 };
    // Those held behind something before: still in their way a step on? (Then they stay held.)
    if (limits.size) {
      byId.clear(); for (const v of cars) byId.set(v.id, v);
      for (const [id, oid] of limits) {
        const a = byId.get(id), A = a && boxes.get(id), O = boxes.get(oid);
        if (!A || !O || a.parked || byId.get(oid)?.parked || limits.get(oid) === id) { limits.delete(id); continue; }
        // (Let go the moment what it was held behind moves off the same way: a queue moves off
        // together, each keeping its room -- held until the one ahead had drawn a car's room
        // clear, each car of a line started a beat after the last. 2026-12-13.)
        { const o = byId.get(oid); if (o && o.moving && (o.speed || 0) > 0.3 && A.fx * O.fx + A.fz * O.fz > 0.7 && (O.x - A.x) * A.fx + (O.z - A.z) * A.fz > 0) { limits.delete(id); continue; } }
        const inline = A.fx * O.fx + A.fz * O.fz > 0.7 && Math.abs((O.x - A.x) * A.fz - (O.z - A.z) * A.fx) < 1.0;
        const on = S.probe_m + (inline && !a.bike ? S.queue_m : 0);
        TB.fx = A.fx; TB.fz = A.fz; TB.hw = A.hw; TB.hl = A.hl + on / 2; TB.x = A.x + A.fx * on / 2; TB.z = A.z + A.fz * on / 2;
        if (boxesMeet(TB, O)) log.blocked.push(id, oid); else limits.delete(id);
      }
      if (limits.size > 600) limits.clear();
    }
    const moved = new Set(), movedNow = new Set();
    for (let round = 0; round < 8; round += 1) {
    let changed = 0;
    vg = grid(cars, 10);
    movedNow.clear();
    // (After the first round, only the cars set somewhere new are looked at again.)
    for (const a of round === 0 ? cars : moved) {
      for (const b of vg.near(a.x, a.z, tmp)) {
        if (b === a || (round === 0 || moved.has(b)) && String(a.id) > String(b.id)) continue;
        const A = boxes.get(a.id), B = boxes.get(b.id);
        if (!boxesMeet(A, B)) continue;
        // (A car under way against a parked one: only where it is really in its space.)
        if (a.parked !== b.parked && !a.fixed && !b.fixed) {
          const pk = a.parked ? A : B;
          // (One driven by the rules -- ``sim`` -- keeps its lane by them: it is held for a parked car
          // only where that is well out in its lane, not for a corner its body swings over as it
          // turns. Held for every brush, the traffic stood behind parked cars: 12-12.)
          const mv = a.parked ? b : a, skin = mv.sim ? S.in_way_m : S.parked_skin_m;
          pk.hl -= skin; pk.hw -= skin;
          const meets = boxesMeet(A, B);
          pk.hl += skin; pk.hw += skin;
          if (!meets) continue;
          // (2026-12-13: and not held for it even then. The rules are told it is in the way --
          // ``inWay`` -- and their driver stops short of it and goes round, over the middle line
          // where nothing comes. Held here it never did: the driver saw its own way clear, was
          // held all the same, and the street stood behind it -- most of all a car pulling in to
          // its own spot between two parked ones, stood half on the pavement for good.)
          if (mv.sim) {
            const pkCar = a.parked ? a : b;
            // (Only one that STAYS in its way: a corner swung over as it turns, a mirror passed, is
            // nothing to stop for -- told of every touch, the drivers backed up and went round
            // parked cars that were never in their lane, 176 times in two and a half minutes.)
            const key = `${mv.id}|${pkCar.id}`, since = touching.get(key);
            if (since === undefined || clock - since.last > 0.5) touching.set(key, { at: clock, last: clock }); else since.last = clock;
            const lasted = clock - touching.get(key).at;
            if (lasted >= S.in_way_s && (mv.ends ?? 99) >= S.road_ends_m && log.inWay.length < 40 && !log.inWay.includes(pkCar)) log.inWay.push(pkCar);
            stats.hold_by.parked_told = (stats.hold_by.parked_told || 0) + 1;
            continue;
          }
        }
        // Which gives way: a parked one shares a moving one's space -- the moving one waits;
        // both parked -- the later id is set along its kerb; both on the move or stopped in
        // traffic -- the one behind is held back.
        let mover, other;
        const aStill = a.parked || !a.moving, bStill = b.parked || !b.moving;
        if (a.fixed && b.fixed) continue;
        if (a.parked && b.parked || (a.fixed || b.fixed) && (a.parked || b.parked) && !(a.moving && !a.fixed) && !(b.moving && !b.fixed)) {
          const [m, o] = a.fixed ? [b, a] : b.fixed ? [a, b] : String(a.id) < String(b.id) ? [b, a] : [a, b];
          // (Tried and found no room for, this car standing where it does: not tried again.)
          const c0 = parkedAt.get(m.id);
          if (c0 && c0.none && m._cached) continue;
          const Bm = boxes.get(m.id), Bo = boxes.get(o.id);
          // Along its own kerb (its own length's way), the least that clears the other: tried in
          // small steps either way, nearest first; never put in a wall or on a third car. Left
          // where it is if there is no such place -- a car is never hidden for it.
          let put = false;
          Object.assign(TB, Bm);
          for (let k = 1; k <= 28 && !put; k += 1) for (let sg = 1; sg >= -1; sg -= 2) {
            const step = sg * k * 0.25;
            TB.x = Bm.x + Bm.fx * step; TB.z = Bm.z + Bm.fz * step;
            if (boxesMeet(TB, Bo) || wallAt(TB.x, TB.z)) continue;
            let clear = true;
            for (const c of vg.near(TB.x, TB.z, tmp2)) if (c !== m && c !== o && boxesMeet(TB, boxes.get(c.id))) { clear = false; break; }
            if (!clear) continue;
            const dx = TB.x - Bm.x, dz = TB.z - Bm.z;
            m.x += dx; m.z += dz; Bm.x = TB.x; Bm.z = TB.z; put = true; changed += 1; movedNow.add(m);
            if (m.parked && !m.fixed) { const c = parkedAt.get(m.id); parkedAt.set(m.id, { bx: m._bx, bz: m._bz, dx: m.x - m._bx, dz: m.z - m._bz, none: false }); if (!c) m._cached = true; }
            break;
          }
          if (!put && m.parked && !m.fixed) { parkedAt.set(m.id, { bx: m._bx, bz: m._bz, dx: m.x - m._bx, dz: m.z - m._bz, none: true }); m._cached = true; }
          if (!put && round === 0) stats.unresolved += 1;
          if (round === 0) { stats.car_parked += 1; fix("car_parked", m); }
          continue;
        }
        if (a.fixed || b.fixed) { mover = a.fixed ? b : a; other = a.fixed ? a : b; }
        else if (aStill && !bStill) { mover = b; other = a; }
        else if (bStill && !aStill) { mover = a; other = b; }
        else {
          // The one behind: the other is ahead of it along its way.
          const ab = (b.x - a.x) * A.fx + (b.z - a.z) * A.fz, ba = (a.x - b.x) * B.fx + (a.z - b.z) * B.fz;
          [mover, other] = ab > ba ? [a, b] : [b, a];
        }
        // (One pulling out of, or in to, its own spot is the one to give way -- its driver waits
        // for the lane to be clear, fleet.mjs startHold. A car passing was held for it while it
        // was blocked by that car: both stood a minute, 12-13.)
        if (mover.sim && other.sim && (other.ends ?? 99) < S.road_ends_m && (mover.ends ?? 99) >= S.road_ends_m) { stats.car_brush += 1; continue; }
        const M = boxes.get(mover.id), O = boxes.get(other.id);
        let back = 0;
        Object.assign(TB, M);
        const was = mover._held || 0;
        // (Behind one going its own way, in its own lane, it is left a queue's room, not set at
        // its bumper -- where that is not a hop back of a car's length: 12-12.)
        const inline = M.fx * O.fx + M.fz * O.fz > 0.7 && Math.abs((O.x - M.x) * M.fz - (O.z - M.z) * M.fx) < 1.0;
        // (``found``: there is room within a car's length or three. At the very start of its way there is none further back.)
        let found = false;
        const clearAt = (queue) => {
          TB.hl = M.hl + queue / 2; found = false;
          for (let k = 1, lx = NaN, lz = NaN; k <= 48; k += 1) {
            back = k * 0.25; holdBack(mover, was + back, HB);
            if (HB.x === lx && HB.z === lz) break; lx = HB.x; lz = HB.z;
            TB.fx = -Math.sin(HB.yaw || 0); TB.fz = -Math.cos(HB.yaw || 0);
            TB.x = HB.x + TB.fx * queue / 2; TB.z = HB.z + TB.fz * queue / 2;
            if (!boxesMeet(TB, O)) { found = true; break; }
          }
          TB.x = HB.x; TB.z = HB.z; TB.hl = M.hl;
        };
        clearAt(inline && !mover.bike && !other.bike ? S.queue_m : 0);
        if (inline && back > S.hop_most_m) clearAt(0);
        // (No room behind it for one that goes by the timetable: it goes on by that. Set back all the same, twelve metres a
        // round and eight rounds a frame, it was kilometres late in a minute, stood at the start of its way in the lane, and the
        // street filled up behind it: docs/172, 2026-12-25.)
        if (!found && !mover.sim) { holdBack(mover, was, HB); mover.x = HB.x; mover.z = HB.z; mover.yaw = HB.yaw; stats.car_brush += 1; continue; }
        // Held from here on, by the rules, until what it met has gone on (``limits``).
        // (``sim``: driven by the rules this frame, on from where it was -- not one put down here.)
        { const k = other.parked ? "parked" : other.moving ? "moving" : "still"; stats.hold_by[k] = (stats.hold_by[k] || 0) + 1; }
        // (Never each held for the other: of two, the one held first stays held, the other goes.)
        if (mover.sim && !mover.fixed && limits.get(other.id) !== mover.id) { if (limits.get(mover.id) !== other.id || !log.blocked.includes(mover.id)) log.blocked.push(mover.id, other.id); limits.set(mover.id, other.id); }
        // (Never a hop: to be clear of what it has come to overlap -- one alongside it or across
        // it, a lane changed into, a corner cut, a bus's length -- this one would be set back a
        // car's length and more in one frame, in plain sight: a car that vanished from where it
        // was. It stays, held, and the two draw apart as they go; a hop is seen, a brush is not.)
        // (Unless they do not: two still in one another after ``brush_s`` are set apart after all.)
        if (mover.sim && back > S.hop_clear_m) {
          const since = brushed.get(mover.id);
          if (since === undefined || since.by !== other.id || clock - since.at > S.brush_s + 4) brushed.set(mover.id, { by: other.id, at: clock });
        }
        if (mover.sim && back > S.hop_clear_m && clock - brushed.get(mover.id).at < S.brush_s) { holdBack(mover, was, HB); mover.x = HB.x; mover.z = HB.z; mover.yaw = HB.yaw; stats.car_brush += 1; continue; }
        // (What stood in its way: a parked car only where it is well out in the lane.)
        if (!other.moving && !other.fixed && log.inWay.length < 40 && !log.inWay.includes(other)) {
          let deep = !other.parked;
          if (!deep) { O.hl -= S.in_way_m; O.hw -= S.in_way_m; deep = boxesMeet(M, O); O.hl += S.in_way_m; O.hw += S.in_way_m; }
          if (deep) log.inWay.push(other);
        }
        mover.x = HB.x; mover.z = HB.z; mover.yaw = HB.yaw; Object.assign(M, TB);
        mover._held = was + back; held.set(mover.id, mover._held);
        if (mover.moving) { mover.moving = false; mover.speed = 0; mover.braking = true; }
        changed += 1; movedNow.add(mover);
        if (round === 0) { stats.car_car += 1; fix("car_car", mover); }
      }
    }
    if (!changed) break;
    moved.clear(); for (const m of movedNow) moved.add(m);
    }
    // On the carriageway as drawn (2026-12-11): a car or a bicycle under way -- not pulling out of
    // or into its own spot (``ends`` within road_ends_m) -- whose body has gone over a kerb is
    // set back on the road sideways (never along its way), the least it takes, into no other
    // vehicle; the shift is let go at road_release_ms as soon as it is not needed.
    if (S.road_keep && roadAt && globalThis.__kerbsideFixes1211 !== false) {
      const onRoadAt = (v, B, off, rx, rz) => {
        const cx = v.x + rx * off, cz = v.z + rz * off, hl = B.hl - S.road_inset_m, hw = B.hw - S.road_inset_m;
        if (roadAt(cx, cz) !== true) return false;
        for (const [a, b] of CORNERS) if (roadAt(cx + B.fx * hl * a + rx * hw * b, cz + B.fz * hl * a + rz * hw * b) !== true) return false;
        return true;
      };
      const clearOf = (v, B, off, rx, rz) => {
        TB.x = v.x + rx * off; TB.z = v.z + rz * off; TB.fx = B.fx; TB.fz = B.fz; TB.hl = B.hl; TB.hw = B.hw;
        for (const o of cars) if (o !== v && boxesMeet(TB, boxes.get(o.id))) return false;
        return true;
      };
      // (Twice: a car in a queue that could not be moved for the one beside or behind it is
      // tried again once those have been -- at a skewed junction the whole queue goes over.)
      let pending = cars;
      for (let round = 0; round < 2 && pending.length; round += 1) {
        const again = [];
        for (const v of pending) {
          if (v.fixed || v.parked || (v.ends ?? 99) < S.road_ends_m) { roadShift.delete(v.id); continue; }
          const B = boxes.get(v.id), rx = -B.fz, rz = B.fx;
          const had = roadShift.get(v.id) || 0;
          // Letting go of last frame's shift, if the road allows; else the least that does.
          const easing = Math.sign(had) * Math.max(0, Math.abs(had) - S.road_release_ms * dt);
          let off = null;
          // (Last frame's shift kept only where it is still clear of every other vehicle: a car
          // come up beside since was driven into, at a skewed junction, 2026-12-11.)
          if (onRoadAt(v, B, easing, rx, rz) && (easing === 0 || clearOf(v, B, easing, rx, rz))) off = easing;
          else if (had !== 0 && onRoadAt(v, B, had, rx, rz) && clearOf(v, B, had, rx, rz)) off = had;
          else {
            for (let k = 1; k * S.road_step_m <= S.road_most_m && off === null; k += 1) for (const sg of [1, -1]) {
              const o = sg * k * S.road_step_m;
              if (onRoadAt(v, B, o, rx, rz) && clearOf(v, B, o, rx, rz)) { off = o; break; }
            }
          }
          if (off === null) { if (round === 0) again.push(v); else { if (roadAt(v.x, v.z) !== true) stats.road_unresolved += 1; roadShift.delete(v.id); } continue; }
          if (off === 0) { roadShift.delete(v.id); continue; }
          v.x += rx * off; v.z += rz * off; B.x = v.x; B.z = v.z; roadShift.set(v.id, off);
          if (Math.abs(off) > Math.abs(easing) + 1e-6) { stats.car_road += 1; fix("car_road", v); }
        }
        pending = again;
      }
    }
    // A bicycle stood by a door (no rider) is stood out of the wall, not in it.
    for (const v of cars) {
      if (!v.bike || v.moving || v.fixed || !wallAt(v.x, v.z)) continue;
      const s0 = nearestOpen(v.x, v.z, (x, z) => !wallAt(x, z), [0.2, 0.4, 0.6, 0.9, 1.3], 12);
      if (s0) { v.x = s0.x; v.z = s0.z; boxes.set(v.id, boxOf(v, dims, S.car_gap_m / 2)); fix("bike_wall", v); }
    }
    // Each body's box with room round it for someone standing by it, once a frame.
    const bodyGrid = grid(cars, 8), padded = padMap; padded.clear();
    for (const v of cars) padded.set(v.id, boxOf(v, dims, S.car_pad_m));
    const inAnyCar = (x, z) => { for (const v of bodyGrid.near(x, z, tmp3)) if (inBox(padded.get(v.id), x, z)) return v; return null; };
    const open = (x, z) => !wallAt(x, z) && !inAnyCar(x, z);
    const pavement = (x, z) => open(x, z) && !roadAt(x, z);

    // 5. People apart: a body's width between them -- before the steps below, and again after
    // them (a step out of a car's side can put someone on someone else).
    const apart = (rounds, count) => {
      for (let round = 0; round < rounds; round += 1) {
        const g = grid(folk, S.gap_m * 2);
        let moved = 0;
        for (const a of folk) {
          for (const b of g.near(a.x, a.z, tmp)) {
            if (b === a || String(a.id) > String(b.id)) continue;
            let dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
            if (d >= S.gap_m) continue;
            if ((a.fixed || a.rail) && (b.fixed || b.rail)) continue;
            if (d < 1e-4) { const ang = (hashOf(`${a.id}~${b.id}`) % 6283) / 1000; dx = Math.cos(ang); dz = Math.sin(ang); d = 1; } else { dx /= d; dz /= d; }
            const need = S.gap_m - Math.min(d, S.gap_m);
            // Each half the way, unless that puts one in a wall, a car or a road it was not on;
            // failing that, the two step past each other sideways.
            const aOk = (x, z) => !a.fixed && !a.rail && open(x, z) && (roadAt(a.x, a.z) || !roadAt(x, z)), bOk = (x, z) => !b.fixed && !b.rail && open(x, z) && (roadAt(b.x, b.z) || !roadAt(x, z));
            let done = false;
            for (const [ux, uz] of [[dx, dz], [-dz, dx], [dz, -dx]]) {
              const h = need / 2;
              if (aOk(a.x - ux * h, a.z - uz * h) && bOk(b.x + ux * h, b.z + uz * h)) { a.x -= ux * h; a.z -= uz * h; b.x += ux * h; b.z += uz * h; done = true; break; }
              if (bOk(b.x + ux * need, b.z + uz * need)) { b.x += ux * need; b.z += uz * need; done = true; break; }
              if (aOk(a.x - ux * need, a.z - uz * need)) { a.x -= ux * need; a.z -= uz * need; done = true; break; }
            }
            if (done) { moved += 1; if (round === 0 && count) { stats.ped_ped += 1; fix("ped_ped", a); } }
          }
        }
        if (!moved) break;
      }
    };
    apart(S.rounds, true);

    // 2-4. Each person: out of any car, out of any building, off the roadway if stood there.
    for (const p of folk) {
      // (``rail``: on their own way -- walk-rails.mjs -- which keeps them off the road, out of walls
      // and cars and apart from others by itself: seen here by everyone else, never moved.)
      if (p.fixed || p.rail) continue;
      const was = lastAt.get(p.id);
      const standing = p.moving === false || (was && Math.hypot(p.x - was.x, p.z - was.z) < 0.02 * Math.max(1, dt * 30));
      // (A walk-off already going: on from where they have got to.)
      const w = walkOff.get(p.id);
      if (w && (w.dx || w.dz)) {
        // (Going again, and off the road: the step aside let go at a walk, back onto their way.)
        if (!standing && !roadAt(p.x + w.dx, p.z + w.dz) && !w.to) { const L = Math.hypot(w.dx, w.dz), k = Math.max(0, 1 - (S.walk_off_ms * dt) / Math.max(L, 1e-6)); w.dx *= k; w.dz *= k; }
        p.x += w.dx; p.z += w.dz;
        if (Math.hypot(w.dx, w.dz) < 0.01 && !w.to) walkOff.delete(p.id);
      }
      const car = inAnyCar(p.x, p.z);
      if (car) {
        const b = boxOf(car, dims, S.car_pad_m + 0.02), q = local(b, p.x, p.z);
        // To the nearer side (or end), then on round if that side is a wall.
        const outs = [[0, Math.sign(q.v || 1) * b.hw], [0, -Math.sign(q.v || 1) * b.hw], [Math.sign(q.u || 1) * b.hl, 0], [-Math.sign(q.u || 1) * b.hl, 0]]
          .map(([u, v]) => (u ? { u, v: q.v } : { u: q.u, v })).sort((m, n) => Math.hypot(m.u - q.u, m.v - q.v) - Math.hypot(n.u - q.u, n.v - q.v));
        let put = false;
        for (const o of outs) {
          const x = b.x + b.fx * o.u + b.fz * o.v, z = b.z + b.fz * o.u - b.fx * o.v;
          if (open(x, z)) { p.x = x; p.z = z; put = true; break; }
        }
        if (!put) { const s = nearestOpen(p.x, p.z, open); if (s) { p.x = s.x; p.z = s.z; } else stats.unresolved += 1; }
        stats.ped_car += 1; fix("ped_car", p);
      }
      if (wallAt(p.x, p.z)) {
        const s = nearestOpen(p.x, p.z, pavement) || nearestOpen(p.x, p.z, open);
        if (s) { p.x = s.x; p.z = s.z; } else stats.unresolved += 1;
        stats.ped_wall += 1; fix("ped_wall", p);
      }
      // (Waiting to cross is done at the kerb, on the pavement: whoever waits in the roadway's edge
      // is stepped back up onto it.)
      if (roadAt(p.x, p.z) && standing && p.kerbWait) { const s0 = nearestOpen(p.x, p.z, pavement, [0.15, 0.3, 0.5, 0.8], 12); if (s0) { p.x = s0.x; p.z = s0.z; stats.ped_road += 1; fix("ped_road", p); } }
      if (roadAt(p.x, p.z) && standing && !p.kerbWait) {
        const ww = walkOff.get(p.id) || { dx: 0, dz: 0, still: 0 };
        ww.still += dt;
        if (ww.still >= S.still_s) {
          if (!ww.to) { const s = nearestOpen(p.x, p.z, pavement, ROAD_OUT_R); ww.to = s ? { x: s.x, z: s.z } : null; if (s) { stats.ped_road += 1; fix("ped_road", p); } else stats.unresolved += 1; }
          if (ww.to) {
            const tx = ww.to.x - p.x, tz = ww.to.z - p.z, L = Math.hypot(tx, tz), st = Math.min(L, S.walk_off_ms * dt);
            if (L > 1e-3) { ww.dx += (tx / L) * st; ww.dz += (tz / L) * st; p.x += (tx / L) * st; p.z += (tz / L) * st; p.yaw = Math.atan2(-tx, -tz); p.moving = L > 0.05; p.walkingOff = true; }
            if (hold && p.walk) hold(p, dt);
          }
        }
        walkOff.set(p.id, ww);
      } else if (walkOff.has(p.id)) { const ww = walkOff.get(p.id); ww.still = 0; if (!standing || !roadAt(p.x, p.z)) ww.to = null; }
      lastAt.set(p.id, { x: p.x, z: p.z });
    }

    apart(3, false);

    // The look-ahead: where two walkers would meet within ahead_s at their pace and heading, the
    // one that would get there later waits a moment.
    if (hold) {
      const movers = folk.filter((p) => p.moving && p.walk && !p.walkingOff && !p.rail);
      const g = grid(movers, 4);
      for (const a of movers) {
        const va = a.speed || 1.3, ax = -Math.sin(a.yaw || 0) * va, az = -Math.cos(a.yaw || 0) * va;
        for (const b of g.near(a.x, a.z, tmp)) {
          if (b === a || String(a.id) > String(b.id)) continue;
          const vb = b.speed || 1.3, bx = -Math.sin(b.yaw || 0) * vb, bz = -Math.cos(b.yaw || 0) * vb;
          let hit = -1;
          for (let t = S.ahead_step_s; t <= S.ahead_s + 1e-6; t += S.ahead_step_s) {
            if (Math.hypot(a.x + ax * t - b.x - bx * t, a.z + az * t - b.z - bz * t) < S.ahead_gap_m) { hit = t; break; }
          }
          if (hit < 0) continue;
          // (Walking side by side, the same way: they are company, not in each other's way.)
          if (ax * bx + az * bz > 0.8 * va * vb && Math.hypot(a.x - b.x, a.z - b.z) < 1.2) continue;
          stats.ahead_pairs += 1;
          // The later to the meeting point waits: the one the other is ahead of, else the later id.
          const aheadOfA = (b.x - a.x) * ax + (b.z - a.z) * az, aheadOfB = (a.x - b.x) * bx + (a.z - b.z) * bz;
          const waiter = aheadOfA > aheadOfB ? a : aheadOfB > aheadOfA ? b : String(a.id) > String(b.id) ? a : b;
          if (log.pairs.length < 200) log.pairs.push({ a: { x: a.x, z: a.z, vx: ax, vz: az }, b: { x: b.x, z: b.z, vx: bx, vz: bz }, t: hit, waiter: null });
          if (roadAt(waiter.x, waiter.z)) continue;   // nobody waits in the road
          if (log.pairs.length) log.pairs[log.pairs.length - 1].waiter = waiter === a ? "a" : "b";
          hold(waiter, dt); waiter.yielding = true; stats.ahead_yields += 1;
        }
      }
    }
    for (const o of [...cars, ...folk]) if (!o.fixed) o._solid = { ox: o.x - o._bx, oz: o.z - o._bz, oyaw: (o.yaw || 0) - (o._byaw || 0) };
    if (lastAt.size > 6000) lastAt.clear();
    if (walkOff.size > 2000) walkOff.clear();
    if (held.size > 2000) held.clear();
    if (parkedAt.size > 6000) parkedAt.clear();
    return stats;
  }
  //: ``id`` is no longer held back here (the traffic's rules have taken it as where it is: view.mjs).
  const letGo = (id) => held.delete(id);
  return { settle, log, letGo, stats: () => ({ ...stats, hold_by: { ...stats.hold_by } }), reset: () => { for (const k of Object.keys(stats)) stats[k] = typeof stats[k] === "number" ? 0 : {}; } };
}
