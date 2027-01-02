// The people on foot near the Unreal player, as the page moves them (view.mjs framePeople): each
// one on their way is one body on rails (docs/city/walk-rails.mjs) -- round whoever is in the way
// on a diagonal, stood behind one they cannot pass, waiting at the kerb for the light or a gap,
// turning on the spot by stepping round -- and nobody else is put anywhere at once: they walk
// there, and turn at a body's pace.
//
// Before this the sidecar put everyone where their day had them, and whoever would have walked into
// you up to a metre to one side of that in one step: they slid round you, their legs going on
// (the owner, 2026-12-23: "it tried to just slide to the side unnaturally instead of stepping").
//
// ``host``: walkEnds(pave, d, side, a0, a1, reach, f), holdWalk(key, dt, hold, most), lagOf(key) -> s,
// wallAt(x, z), roadAt(x, z), signalAt(node, bearing, tsec).
import { alongRoute, distToSegment, hash32 } from "../../docs/city/people.mjs";
import { VEHICLE_DIMS } from "../../docs/city/vehicles.mjs";
import { RAILS, STAND, TURN, createRails } from "../../docs/city/walk-rails.mjs";

//: Those nearer the player than this are on rails (view.mjs's near ring: close-lock.mjs CLOSE).
export const NEAR_M = 82;
//: view.mjs waitsAtKerb: the gap wanted in the traffic (s), the pace over a crossing (m/s), the time in
//: hand past a car's line (s), how long a driver or a walker is patient (s), how far back they stand (m).
const CROSS_GAP_S = 4, WALK_OVER_MS = 1.35, CROSS_MARGIN_S = 2, CAR_TURN_S = 6, WALKER_PATIENCE_S = 18, KERB_BACK_M = [1.2, 0.5, 5], KERB_CLEAR_M = 0.8;
//: A car over a crossing is walked round once it has stood so long, by who has waited so long: at a driveway's mouth, at a street (s).
const ROUND_CAR_S = [4, 5, 20], LANE_NEAR_M = 10, BEHIND_M = 0.3;
//: Those who wait to cross stand this far from one another (m), and look for it from so far before the kerb.
const ROOM_M = 0.76, QUEUE_M = 14;
//: Whoever is not on rails turns no quicker than this, and from this rate their legs step (rad/s).
const TURN_RAD_S = 3.4, STEP_TURN_RAD_S = 0.9, STEP_TURN_MS = 0.6;
//: Put further off than ``jump_m``, they are there at once (out of sight, or a door: nothing walks
//: that in a step); nearer, they walk it, at up to this much their pace; nearer than ``slack_m``, stood.
const WALK_TO = { jump_m: 14, share: 1.35, slack_m: 0.12, face_m: 0.35 };
//: A car's body is kept this far off (m), looked up by cells of this size.
const CAR_PAD_M = 0.3, CELL_M = 4;
const wrap = (a) => { let y = (a + Math.PI) % (Math.PI * 2); if (y < 0) y += Math.PI * 2; return y - Math.PI; };

export class Walkers {
  constructor(host) {
    this.host = host; this.drawn = new Map(); this.cells = new Map(); this.boxes = new Map(); this.ends = new WeakMap(); this.traffic = []; this.sweptAt = 0; this.stood = new Map(); this.now = 0;
    this.stats = { railed: 0, off: 0, jumps: 0, step_turns: 0, walked_to: 0 };
    this.rails = createRails({
      at: (w, d) => host.walkEnds(w.pave, d, 0, w.a0 || null, w.a1 || null, w.reach ?? 8, null),
      ground: (x, z) => (host.wallAt(x, z) ? 2 : this.carAt(x, z) ? 3 : host.roadAt(x, z) ? 1 : 0),
    });
  }

  //: How long a car has stood where it is (s). (Its own ``held`` is only the wait behind other cars, not for people.)
  stoodFor(v) { const q = this.stood.get(v.id); return q ? (this.now - q.t) / 1000 : 0; }

  //: The cars' bodies as last placed: ``cars`` [{x, z, yaw, speed, model, parked, ...}].
  setCars(cars) {
    this.traffic = cars; this.boxes.clear();
    const stood = new Map();
    for (const v of cars) if ((v.speed || 0) < 0.3) { const q = this.stood.get(v.id); stood.set(v.id, q && Math.abs(q.x - v.x) + Math.abs(q.z - v.z) < 1 ? q : { x: v.x, z: v.z, t: this.now }); }
    this.stood = stood;
    for (const v of cars) {
      if (v.model === "bike" || !Number.isFinite(v.x)) continue;
      const [w, , l] = VEHICLE_DIMS[v.model] || VEHICLE_DIMS.sedan, hl = l / 2 + CAR_PAD_M, hw = w / 2 + CAR_PAD_M, reach = Math.hypot(hl, hw);
      const box = { x: v.x, z: v.z, fx: -Math.sin(v.yaw || 0), fz: -Math.cos(v.yaw || 0), hl, hw };
      for (let i = Math.floor((v.x - reach) / CELL_M); i <= Math.floor((v.x + reach) / CELL_M); i += 1) for (let j = Math.floor((v.z - reach) / CELL_M); j <= Math.floor((v.z + reach) / CELL_M); j += 1) {
        const key = i * 100003 + j, cell = this.boxes.get(key);
        if (cell) cell.push(box); else this.boxes.set(key, [box]);
      }
    }
  }
  carAt(x, z) {
    for (const b of this.boxes.get(Math.floor(x / CELL_M) * 100003 + Math.floor(z / CELL_M)) || []) {
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx * b.fx + dz * b.fz) < b.hl && Math.abs(dx * b.fz - dz * b.fx) < b.hw) return true;
    }
    return false;
  }

  //: Whether a walker a step short of a crosswalk waits there: for the light, or a gap in the
  //: traffic (view.mjs waitsAtKerb, which says why each part is as it is).
  waitsAtKerb(walk, tsec, pos, hesitated = -1) {
    const list = walk.pave?.crossings, H = this.host;
    if (!list?.length) return false;
    for (const cr of list) if (walk.d > cr.s0 + 0.05 && walk.d < cr.s1 - 0.05) return false;
    if (H.roadAt(pos.x, pos.z)) return false;
    const waited = H.lagOf(walk.key), back0 = KERB_BACK_M[0] + KERB_BACK_M[1] * (hash32(walk.key) % KERB_BACK_M[2]);
    for (let i = 0; i < list.length; i += 1) {
      const cr = list[i], before = walk.dir > 0 ? cr.s0 - walk.d : walk.d - cr.s1, other = walk.dir > 0 ? list[i - 1] : list[i + 1];
      const room = other ? (walk.dir > 0 ? cr.s0 - other.s1 : other.s0 - cr.s1) - KERB_CLEAR_M : Infinity;
      if (room < 0.3 || before < -0.05 || before > Math.min(back0, room)) continue;
      const over = Math.max(2, (cr.s1 - cr.s0) / WALK_OVER_MS), red = (t) => H.signalAt(cr.node, cr.bearing, t) === "red";
      if (cr.signal && cr.node !== undefined && (!red(tsec) || (waited < WALKER_PATIENCE_S * 2 && (!red(tsec + over * 0.5) || !red(tsec + over * 0.85))))) return true;
      let ends = this.ends.get(cr);
      if (!ends || ends.pave !== walk.pave || ends.s0 !== cr.s0 || ends.s1 !== cr.s1) this.ends.set(cr, ends = { pave: walk.pave, s0: cr.s0, s1: cr.s1, a: alongRoute(walk.pave, cr.s0), b: alongRoute(walk.pave, cr.s1) });
      const { a, b } = ends, len = Math.hypot(b.x - a.x, b.z - a.z) || 1, ux = (b.x - a.x) / len, uz = (b.z - a.z) / len, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      if (H.racedAt?.(mx, mz)) return true;      // (a race is coming through: live/play-race.mjs)
      for (const v of this.traffic) {
        if (v.parked || Math.abs(v.x - mx) > 60 || Math.abs(v.z - mz) > 60) continue;
        const vl = (VEHICLE_DIMS[v.model] || VEHICLE_DIMS.sedan)[2], sp = v.speed || 0, near = distToSegment(v.x, v.z, a.x, a.z, b.x, b.z);
        // (One that stands over the crossing and does not go: round it, as the rails go round whatever stands. Waiting for it, forty
        // people stood at one driveway behind a car that waited for them, 2027-01-02.)
        if (sp < 0.3 && waited > (cr.lane ? ROUND_CAR_S[1] : ROUND_CAR_S[2]) && this.stoodFor(v) > ROUND_CAR_S[0]) continue;
        // (A driveway: whoever turns in or out of it, not the street's traffic that goes by along it.)
        if (cr.lane && near > LANE_NEAR_M) continue;
        if (near < (sp < 0.3 ? vl / 2 - 0.6 : vl / 2 + 1.2)) return true;
        const gone = hesitated >= RAILS.hesitate_s && !cr.signal;
        if (!gone && sp < 0.3 && v.held > CAR_TURN_S && waited < WALKER_PATIENCE_S && near < vl / 2 + 8) return true;
        if (sp < 0.5 || v.dwelling) continue;
        const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), den = fx * uz - fz * ux;
        if (Math.abs(den) < 0.2) continue;
        const px = a.x - v.x, pz = a.z - v.z, t = (px * uz - pz * ux) / den, k = (px * fz - pz * fx) / den;
        const need = gone ? 1.6 : waited > WALKER_PATIENCE_S ? CROSS_GAP_S : Math.max(CROSS_GAP_S, Math.max(0, Math.min(len, walk.dir > 0 ? k : len - k)) / WALK_OVER_MS + CROSS_MARGIN_S);
        if (t > 0 && k > -2 && k < len + 2 && (t - vl / 2) / sp < need) return true;
      }
    }
    return false;
  }

  //: Whether they are about to step into a street a race comes down, marked crossing or not: corners cut and streets crossed between two
  //: crossings are on nobody's list. ``to``: where they would be next, else a step ahead. Who is in the street already goes on over it,
  //: but for the last of it: still beside where the racers drive, they let them by.
  steppingOut(at, to = null) {
    const H = this.host; if (!H.racedAt?.(at.x, at.z, 25)) return false;
    if (H.roadAt(at.x, at.z)) {
      if (H.racedAt(at.x, at.z, 4)) return false; const dx = to ? to.x - at.x : -Math.sin(at.yaw || 0), dz = to ? to.z - at.z : -Math.cos(at.yaw || 0), L = Math.hypot(dx, dz); if (L < 1e-3) return false;
      return [0.6, 1.4].some((m) => H.racedAt(at.x + dx / L * m, at.z + dz / L * m, 4));
    }
    if (to) return H.roadAt(to.x, to.z) && H.racedAt(to.x, to.z, 16);
    const fx = -Math.sin(at.yaw || 0), fz = -Math.cos(at.yaw || 0);
    return [0.5, 1].some((m) => H.roadAt(at.x + fx * m, at.z + fz * m) && H.racedAt(at.x + fx * m, at.z + fz * m, 16));
  }

  //: Whether a crossing begins within ``m`` metres on their way.
  toKerb(walk, m) { return Boolean(walk.pave?.crossings?.some((c) => { const before = walk.dir > 0 ? c.s0 - walk.d : walk.d - c.s1; return before > -0.05 && before < m; })); }
  //: Whether whoever comes up to a crossing where others stand waiting stops behind them, room between: they went on into
  //: them after five seconds, as past anyone who stands about, and a busy corner stood inside itself (2026-12-30).
  queued(walk, at, others) {
    if (!this.toKerb(walk, QUEUE_M)) return false;
    // (As far ahead as it takes them to stop.)
    const v = at.v || 0, look = 0.2 + v * 0.1 + v * v / (2 * RAILS.brake), yaw = at.yaw || 0, hx = -Math.sin(yaw), hz = -Math.cos(yaw);
    for (const q of others) {
      if (!q.kerb || q.moving || Math.cos((q.yaw || 0) - yaw) < 0.5) continue;
      // (Behind, not beside: two who came side by side each waited for the other when the way had long been free, 2027-01-02.)
      if ((q.x - at.x) * hx + (q.z - at.z) * hz < BEHIND_M) continue;
      const dx = q.x - at.x, dz = q.z - at.z, now = Math.hypot(dx, dz), next = Math.hypot(dx - hx * Math.min(look, Math.max(0, dx * hx + dz * hz)), dz - hz * Math.min(look, Math.max(0, dx * hx + dz * hz)));
      if (next < ROOM_M && next < now) return true;
    }
    return false;
  }
  //: Come on the scene with others already standing there: so far back along their way that nobody is on the same spot.
  roomFor(id, walk, pos, pace) {
    // (The rails put them that much behind their day.)
    const lead = (walk.dir || 1) * pace * RAILS.follow_s;
    const at = (d) => this.host.walkEnds(walk.pave, d, 0, walk.a0 || null, walk.a1 || null, walk.reach ?? 8, null), taken = [...this.near(id, pos.x, pos.z), ...this.come];
    for (let k = 0; k < 90; k += 1) { const d = walk.d - (walk.dir || 1) * k * 0.35; if (d < 0 || d > walk.pave.length) break; const p = at(Math.max(0, d - lead)); if (!taken.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < ROOM_M)) return { ...walk, d }; }
    return walk;
  }

  //: Those near (x, z) as last drawn, ``id`` left out.
  near(id, x, z, out = []) {
    const cx = Math.floor(x / CELL_M), cz = Math.floor(z / CELL_M);
    for (let i = cx - 2; i <= cx + 2; i += 1) for (let j = cz - 2; j <= cz + 2; j += 1) for (const q of this.cells.get(i * 100003 + j) || []) if (q.id !== id) out.push(q);
    return out;
  }

  //: Everyone on foot, placed: ``people`` [{e: {p}, pos}] from their day, ``you`` {x, z, yaw, speed}
  //: on foot (null: driving, or not said). ``dt`` s, ``now`` ms, ``tsec`` the lights' clock. Changes
  //: nothing of ``pos``: each comes back as a new one, with ``turning`` (rad/s, + the page's way
  //: round) and ``why`` they stand.
  step(people, you, focus, dt, now, tsec) {
    const out = [], me = you ? { id: "!you", x: you.x, z: you.z, yaw: you.yaw || 0, moving: (you.speed || 0) > 0.3, speed: you.speed || 0 } : null;
    this.now = now; this.stats.railed = 0; this.stats.off = 0; this.come = [];
    for (const { e, pos } of people) {
      const id = e.p.id, was = this.drawn.get(id), fresh = !was || now - was.t > 1500;
      // (Coming into sight in the middle of a street racers are about to come down: seen once they are over it. There was no time to get out of it.)
      if (fresh && this.host.racedAt?.(pos.x, pos.z, 16) && this.host.roadAt(pos.x, pos.z)) continue;
      // (In a race you are where they are in under four seconds: along the course ahead they wait at the curb from further off.)
      const far = Math.abs(pos.x - focus.x) > NEAR_M || Math.abs(pos.z - focus.z) > NEAR_M;
      if ((far && !this.host.racedAt?.(pos.x, pos.z, 25)) || !(dt > 0)) {
        out.push({ e, pos });
        this.keep(id, pos.x, pos.z, pos.yaw || 0, Boolean(pos.moving), pos.speed, pos, now, was);
        continue;
      }
      let next = null;
      if (pos.walk?.pave && pos.walk.pave.length >= 1 && pos.moving && !pos.down) {
        const body = this.rails.peek(id, pos.walk), at = body || (fresh ? pos : was);
        const others = this.near(id, at.x, at.z), kerb = this.waitsAtKerb(body ? body.w : pos.walk, tsec, at, body ? body.waited : -1) || this.steppingOut(at);
        const wait = kerb || (Boolean(body) && this.queued(body.w, at, others)), walk = fresh && !body && this.toKerb(pos.walk, 4.5) ? this.roomFor(id, pos.walk, pos, e.p.pace || 1.35) : pos.walk;
        if (me && Math.abs(me.x - at.x) < 6 && Math.abs(me.z - at.z) < 6) others.push(me);
        const own = e.p.pace || 1.35;
        const r = this.rails.step(id, walk, { pace: pos.walk.round ? Math.max(own, Math.min(3, pos.walk.pace || 0)) : Math.min(own * 1.3, Math.max(own, pos.walk.pace || 0)), slow: 0, others, wait, fresh }, dt, now);
        if (r) {
          this.stats.railed += 1;
          // Their day waits for them while they are behind it.
          if (r.behind > RAILS.hold_m || (wait && r.behind > 0.2)) this.host.holdWalk(pos.walk.key, dt, true, 3600);
          else if (r.behind < RAILS.hold_m * 0.5) this.host.holdWalk(pos.walk.key, dt, false);
          next = { ...pos, x: r.x, z: r.z, yaw: r.yaw, moving: r.moving, speed: r.mode === TURN ? 0 : r.speed, through: r.through, activity: r.mode === STAND && r.why ? r.why : pos.activity };
        }
      }
      if (!fresh && next && this.steppingOut(was, next)) next = { ...next, x: was.x, z: was.z, moving: false, speed: 0, activity: "waiting to cross" };
      if (fresh && next) this.come.push({ x: next.x, z: next.z });
      if (!next) { this.stats.off += 1; next = this.walkTo(pos, fresh ? null : was, e.p.pace || 1.35, dt); if (!fresh && this.steppingOut(was, next)) next = { ...next, x: was.x, z: was.z, moving: false, speed: 0, activity: "waiting to cross" }; this.rails.note(id, next.x, next.z, next.yaw, now); }
      const turned = fresh ? 0 : wrap(next.yaw - was.yaw) / dt;
      // Turning where they stand, their feet step round (the page's step turn).
      next.turning = Math.abs(turned) > STEP_TURN_RAD_S && (next.speed || 0) < STEP_TURN_MS + 0.05 ? turned : 0;
      if (next.turning) this.stats.step_turns += 1;
      out.push({ e, pos: next });
      this.keep(id, next.x, next.z, next.yaw, next.moving, next.speed, next, now, was);
    }
    this.cells.clear();
    for (const [id, q] of this.drawn) {
      if (now - q.t > 3000) { this.drawn.delete(id); continue; }
      if (q.t !== now || q.through) continue;
      const key = Math.floor(q.x / CELL_M) * 100003 + Math.floor(q.z / CELL_M), cell = this.cells.get(key);
      if (cell) cell.push(q); else this.cells.set(key, [q]);
    }
    if (now - this.sweptAt > 3000) { this.sweptAt = now; this.rails.sweep(now); }
    return out;
  }
  keep(id, x, z, yaw, moving, speed, pos, now, was) {
    const q = was || { id };
    q.x = x; q.z = z; q.yaw = yaw; q.moving = moving; q.speed = moving ? speed ?? 1.3 : 0; q.down = Boolean(pos.down); q.through = Boolean(pos.through); q.kerb = !moving && pos.activity === "waiting to cross"; q.t = now;
    if (!was) this.drawn.set(id, q);
  }

  //: Someone not on rails, from where they were drawn (``was``) to where their day has them: walked
  //: there facing the way they go, and turned at a body's pace.
  walkTo(pos, was, pace, dt) {
    if (!was || pos.down) return { ...pos };
    const dx = pos.x - was.x, dz = pos.z - was.z, m = Math.hypot(dx, dz);
    if (m > WALK_TO.jump_m) { this.stats.jumps += 1; return { ...pos }; }
    const most = Math.max(pace, pos.moving ? pos.speed ?? pos.walk?.pace ?? pace : 0) * WALK_TO.share * dt, still = !pos.moving && m < WALK_TO.slack_m;
    const go = still ? 0 : Math.min(m, most), going = go > 0.2 * dt;
    // (Past a building's corner on the way there: on by it. Put there at once, they hopped.)
    const x = m > 1e-6 ? was.x + (dx / m) * go : was.x, z = m > 1e-6 ? was.z + (dz / m) * go : was.z;
    const face = going && (m > WALK_TO.face_m || pos.moving) ? (pos.moving && m < 1 ? pos.yaw || 0 : Math.atan2(-dx, -dz)) : pos.yaw || 0;
    const turn = Math.max(-TURN_RAD_S * dt, Math.min(TURN_RAD_S * dt, wrap(face - was.yaw)));
    if (going && !pos.moving) this.stats.walked_to += 1;
    return { ...pos, x, z, yaw: wrap(was.yaw + turn), moving: going, speed: going ? go / dt : 0 };
  }
}
