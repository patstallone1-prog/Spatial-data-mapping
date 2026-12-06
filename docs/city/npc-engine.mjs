// The one mind over everyone on foot near you (docs/106): what each does next is decided here.
//
// What each person on foot did near you was decided in a dozen places, a frame at a time: a step
// round whoever was in the way (npc-steer.mjs), a plan of the next six seconds (walk-plan.mjs), a
// stop for a word (npc-mind.mjs), a wait at a kerb, a hold at a door, a body that would not walk
// into a wall (stride.mjs). Each was right about its own thing and none knew what the others had
// decided, so two could stop to talk in a crosswalk, three could wait in a doorway, and two
// meeting on a narrow pavement could each step the same way for ever.
//
// Here there is one decision-maker, and those are what carries its decisions out. It keeps:
//
//   A. The world, small: a grid of half-metre squares that each say what the ground there is
//      (pavement, roadway, crosswalk, bike lane, doorway, park, kerb ramp ...) -- a byte a square,
//      asked for only where someone is -- and from it what may be done there (AFFORDANCES: walk,
//      stop, wait, talk, sit, cross, queue, enter), by the ground, its width, who is on it and
//      what is going on. Everyone near, as a few numbers each in a spatial hash; no geometry.
//   B. What each wants: their day's errand is the goal that persists; what they might do instead
//      for a while (yield, wait, talk, sit, watch, queue, go somewhere else) is weighed as
//      utility = sum(weight x factor) over need, urgency, opportunity, relationship, cost,
//      feasibility, continuity and risk -- after the hard rules have said whether it may be done
//      at all -- with commitment (a thing begun is kept unless something is better by a margin),
//      least durations, and a threshold for breaking off.
//   C. The way: the route over the streets is the city's own (people.mjs Streets, asked through
//      the host, with what a stretch costs just now); along it, where across the pavement to
//      walk, where to stand, when to go round and when to wait; and one recovery loop for every
//      kind of being stuck (no progress -> what is in the way -> will it pass -> go round, wait
//      somewhere safe, another way, another place -> try again when things change).
//   D. One validator: nobody stops in a roadway, waits or talks in a crosswalk, stands in a
//      doorway or a bike lane, or starts anything with someone without a place for it that both
//      can reach with room to spare; friends who cannot find one put it off.
//   E. One prediction of where everyone and every vehicle will be, how wide the way is past
//      those standing in it, where it is jammed, and how full the place they are going is.
//   F. One life for every action: PROPOSE, VALIDATE, SCORE, PLAN, EXECUTE, MONITOR, then
//      COMPLETE, REPLAN or ABORT.
//
// And between people (V3): each says what it means to do in a few numbers (INTENT: heading, the
// side it will pass on, speed, where it will stop, who goes first); two who meet where only one
// can pass settle who gives way once, by the same rule from either side (room to stand aside,
// time already waited, how pressed, then a stable name), so nobody dances; places to stand are
// reserved and the reservation runs out; a jam is known before it is reached.
//
// Deterministic: no random numbers but those seeded from a name, no clock but the one it is
// given, everyone taken in the order of their names. The same world twice gives the same moves.
// Pure: no page, no three.js (tests/city_npc_engine.test.mjs, tests/city_npc_stress.test.mjs).

import { hash32 } from "./people.mjs";

//: What a square of ground is.
export const KIND = Object.freeze({ UNKNOWN: 0, BLOCKED: 1, ROAD: 2, CROSSWALK: 3, BIKE: 4, SIDEWALK: 5, DOORWAY: 6, PARK: 7, PLAZA: 8, RAMP: 9, ISLAND: 10, OPEN: 11 });
export const KIND_NAME = Object.freeze(Object.keys(KIND).map((k) => k.toLowerCase()));
//: What may be done on it.
export const CAN = Object.freeze({ WALK: 1, STOP: 2, WAIT: 4, SOCIAL: 8, SIT: 16, CROSS: 32, QUEUE: 64, ENTER: 128, BRIEF: 256 });

const K = KIND;
const flags = (...kinds) => { const a = new Uint8Array(16); for (const k of kinds) a[k] = 1; return a; };
//: Ground a person may stand on to wait; ground walked on foot without crossing anything; a
//: roadway of some kind (crossed, never stood in); where nobody stops.
const STAND = flags(K.SIDEWALK, K.PARK, K.PLAZA, K.ISLAND, K.OPEN, K.UNKNOWN);
const FOOT = flags(K.SIDEWALK, K.PARK, K.PLAZA, K.ISLAND, K.OPEN, K.UNKNOWN, K.DOORWAY, K.RAMP);
const ROADLIKE = flags(K.ROAD, K.CROSSWALK, K.BIKE);
const CROSSING = flags(K.CROSSWALK);
const NOSTOP = flags(K.ROAD, K.CROSSWALK, K.BIKE, K.DOORWAY, K.RAMP, K.BLOCKED);
export const isRoadlike = (kind) => ROADLIKE[kind] === 1;
export const isNoStop = (kind) => NOSTOP[kind] === 1;

//: The numbers (m, s).
export const NPC = Object.freeze({
  cell_m: 0.5, tile: 32, max_tiles: 600,     // the ground grid: 1 KB a 16 m tile, at most 0.6 MB
  hash_m: 2,
  aware_s: 0.3,                              // what is round them: about three times a second
  review_s: 3,                               // what they want: every two to five seconds (by the person)
  look_m: 12, sample_m: 1, lateral_m: 3,
  body_m: 0.28, clear_m: 0.15,
  core_m: 0.2,                               // shoulders turned: as near as two can pass, slowly, when there is nothing else for it
  squeeze_after_s: 1.0, squeeze_pace: 0.35,
  two_abreast_m: 1.5,                        // narrower than this, two cannot pass
  wide_m: 2.4,                               // from here a pavement is wide: room to stand and talk
  min_passage_m: 0.8,                        // what must stay open past anyone standing
  keep_right_m: 0.3,
  kerb_look_m: 3.5, kerb_back_m: 0.7, gap_s: 2,
  stall_s: 2.5,                              // not moving this long while meaning to: stuck
  persistent_s: 12,                          // in the way this long: it is not going to pass
  deadlock_s: 30,                            // the recovery threshold
  giveup_s: 150, retry_s: [4, 8, 16, 30],
  yield_max_s: 25, reserve_s: 8, pair_s: 6, wait_class_s: 10,
  passage_green_s: 18,                       // a narrow passage runs one way this long while the other side waits
  reroute_min_s: 15, avoid_memory_s: 180,
  congestion_cell_m: 8, congestion_every_s: 0.5, jam_n: 6, jam_slow: 0.6, jam_look_m: [16, 24, 32, 48],
  queue_most: 6, queue_gap_m: 0.85, door_token_s: 3,
  //: What leaves the engine is steady (the governor, ``say``): a side moves no faster than this
  //: and does not turn back sooner than this; a stand lasts at least this long and so does a go.
  side_ms: 0.9, side_turn_s: 2.0, hold_min_s: 0.8, go_min_s: 0,
  //: A way is changed for a thing in the way once, never twice for the same thing, and no more
  //: than this many times in one trip.
  ways_most: 3,
  late_pace: 1.25, crowd_slow: 0.4,
  spot_reach_m: 6, meet_reach_m: 8,
  //: How much better a new thing must be than the one being done; the least each lasts; what a
  //: thing must be worth to break off the walk for it.
  commit: Object.freeze({ travel: 0, yield: 0.15, wait: 0.1, talk: 0.25, sit: 0.2, queue: 0.2, watch: 0.15, abort: 9 }),
  min_s: Object.freeze({ yield: 1.5, wait: 1, talk: 20, sit: 60, queue: 2, watch: 15, abort: 1e9 }),
  interrupt: 1.25,
});

//: Utility = sum(weight x factor). Cost and risk count against; urgency counts against anything
//: that is not getting on with the day.
export const WEIGHTS = Object.freeze({
  travel: Object.freeze({ need: 0.9, urgency: 0.8, opportunity: 0, relationship: 0, cost: -0.2, feasibility: 0.6, continuity: 0.3, risk: -0.6 }),
  talk: Object.freeze({ need: 0.7, urgency: -1.2, opportunity: 0.35, relationship: 0.8, cost: -0.3, feasibility: 0.5, continuity: 0.3, risk: -0.6 }),
  sit: Object.freeze({ need: 1.0, urgency: -0.9, opportunity: 0.4, relationship: 0, cost: -0.3, feasibility: 0.5, continuity: 0.3, risk: -0.5 }),
  watch: Object.freeze({ need: 0.3, urgency: -1.0, opportunity: 0.9, relationship: 0, cost: -0.3, feasibility: 0.4, continuity: 0.3, risk: -0.6 }),
  wait: Object.freeze({ need: 1.0, urgency: -0.1, opportunity: 0, relationship: 0, cost: -0.2, feasibility: 0.6, continuity: 0.3, risk: -0.8 }),
  yield: Object.freeze({ need: 1.0, urgency: -0.1, opportunity: 0, relationship: 0, cost: -0.2, feasibility: 0.6, continuity: 0.3, risk: -0.8 }),
  queue: Object.freeze({ need: 0.9, urgency: -0.3, opportunity: 0.3, relationship: 0, cost: -0.4, feasibility: 0.6, continuity: 0.3, risk: -0.5 }),
  substitute: Object.freeze({ need: 0.9, urgency: 0.5, opportunity: 0.3, relationship: 0, cost: -0.5, feasibility: 0.7, continuity: 0, risk: -0.5 }),
  abort: Object.freeze({ need: 0.2, urgency: 0, opportunity: 0, relationship: 0, cost: 0, feasibility: 1, continuity: 0, risk: 0 }),
});
export const FACTORS = Object.freeze(["need", "urgency", "opportunity", "relationship", "cost", "feasibility", "continuity", "risk"]);
export function utility(kind, f, W = WEIGHTS) {
  const w = W[kind];
  if (!w) return -Infinity;
  let u = 0;
  for (const k of FACTORS) u += w[k] * (f[k] || 0);
  return u;
}

//: The Spatial Affordance System: what may be done on a square, from its ground, its clear width
//: (m), how crowded it is (0..1) and what is going on ({rain, permitted: a lawful crossing}).
export function affordances(kind, width = 9, crowd = 0, ctx = null) {
  switch (kind) {
    case K.SIDEWALK: {
      // A wide pavement: walk, stop, wait, talk. A narrow one: walk, and stop only briefly.
      if (width >= NPC.wide_m) return CAN.WALK | CAN.STOP | CAN.WAIT | CAN.QUEUE | (crowd > 0.7 ? 0 : CAN.SOCIAL);
      if (width >= NPC.two_abreast_m) return CAN.WALK | CAN.BRIEF | CAN.WAIT | CAN.QUEUE;
      return CAN.WALK | CAN.BRIEF;
    }
    case K.ROAD: return ctx?.permitted ? CAN.CROSS : 0;          // crossed only where it is permitted
    case K.CROSSWALK: return CAN.CROSS;                           // crossed; never waited or talked in
    case K.BIKE: return CAN.CROSS;
    case K.DOORWAY: return CAN.WALK | CAN.ENTER;                  // in and out; the queue stands beside it
    case K.RAMP: return CAN.WALK;
    case K.ISLAND: return CAN.WALK | CAN.WAIT;                    // a refuge half way over
    case K.PARK: case K.PLAZA:
      return CAN.WALK | CAN.STOP | CAN.WAIT | CAN.QUEUE | (crowd > 0.85 ? 0 : CAN.SOCIAL) | (ctx?.rain > 0.5 ? 0 : CAN.SIT);
    case K.OPEN: case K.UNKNOWN:
      return width >= NPC.two_abreast_m ? CAN.WALK | CAN.STOP | CAN.WAIT | (width >= NPC.wide_m && crowd <= 0.7 ? CAN.SOCIAL : 0) : CAN.WALK | CAN.BRIEF;
    default: return 0;
  }
}
//: What each stationary thing needs of the ground it is done on.
const NEEDS = Object.freeze({ stop: CAN.STOP | CAN.BRIEF, wait: CAN.WAIT, yield: CAN.WAIT | CAN.BRIEF, watch: CAN.STOP, sit: CAN.SIT, talk: CAN.SOCIAL, queue: CAN.QUEUE, abort: CAN.WAIT | CAN.STOP | CAN.BRIEF });

//: The ground, a byte a half-metre square, asked for (``classify(x, z)`` -> KIND) only where
//: someone is and kept in 16 m tiles; the oldest tiles go when there are too many.
export class GroundMap {
  constructor(classify, { cell = NPC.cell_m, tile = NPC.tile, maxTiles = NPC.max_tiles } = {}) {
    this.classify = classify; this.cell = cell; this.tile = tile; this.maxTiles = maxTiles;
    this.tiles = new Map(); this.asked = 0;
  }
  kindAt(x, z) {
    const c = this.cell, T = this.tile, ix = Math.floor(x / c), iz = Math.floor(z / c);
    const tx = Math.floor(ix / T), tz = Math.floor(iz / T), key = (tx + 32768) * 65536 + (tz + 32768);
    let t = this.tiles.get(key);
    if (!t) {
      if (this.tiles.size >= this.maxTiles) this.tiles.delete(this.tiles.keys().next().value);
      t = new Uint8Array(T * T).fill(255);
      this.tiles.set(key, t);
    }
    const i = (iz - tz * T) * T + (ix - tx * T);
    let k = t[i];
    if (k === 255) { k = this.classify((ix + 0.5) * c, (iz + 0.5) * c) | 0; t[i] = k; this.asked += 1; }
    return k;
  }
  //: The ground changed there (a street shut, a block put down): asked again when next needed.
  forget(x0 = -Infinity, z0 = -Infinity, x1 = Infinity, z1 = Infinity) {
    if (x0 === -Infinity) { this.tiles.clear(); return; }
    const s = this.cell * this.tile;
    for (const key of [...this.tiles.keys()]) {
      const tx = Math.floor(key / 65536) - 32768, tz = (key % 65536) - 32768;
      if ((tx + 1) * s >= x0 && tx * s <= x1 && (tz + 1) * s >= z0 && tz * s <= z1) this.tiles.delete(key);
    }
  }
  //: The ``n`` oldest tiles let go (the ground is built round you as you go: asked again in time,
  //: a little at once rather than all of it in one frame).
  age(n = 1) { for (const key of this.tiles.keys()) { if (n-- <= 0) break; this.tiles.delete(key); } }
  get bytes() { return this.tiles.size * this.tile * this.tile; }
  //: How far the ground stays ``ok`` (a flag table) from a point along a direction, up to ``most``.
  free(x, z, dx, dz, most, ok = STAND) {
    const step = this.cell / 4;
    let d = 0;
    while (d + step <= most) {
      if (!ok[this.kindAt(x + dx * (d + step), z + dz * (d + step))]) return d + step / 2;
      d += step;
    }
    return most;
  }
  //: The clear width at a square with no direction given: the narrower of its spans east-west
  //: and north-south (a pavement's width, whichever way it runs along the grid).
  widthAt(x, z, ok = STAND) {
    if (!ok[this.kindAt(x, z)]) return 0;
    const m = NPC.lateral_m;
    return Math.min(this.free(x, z, 1, 0, m, ok) + this.free(x, z, -1, 0, m, ok), this.free(x, z, 0, 1, m, ok) + this.free(x, z, 0, -1, m, ok));
  }
}

//: Reasons to wait that are not the way being blocked (looked at again by the clock, not the way).
const NOT_THE_WAY = new Set(["shut", "full", "queue_too_slow"]);
const SAMPLES = Math.round(NPC.look_m / NPC.sample_m) + 1;
const keyOf = (id) => String(id);
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

//: What someone means to do, said in a few numbers for everyone else to read (V3): heading,
//: speed, the side they will pass on (m to their right), where they will stop (or NaN), how
//: pressed they are, and whether they are giving way (1) or going on (0).
export const INTENT = Object.freeze({ HX: 0, HZ: 1, SPEED: 2, SIDE: 3, STOP_X: 4, STOP_Z: 5, PRIORITY: 6, YIELDING: 7, SIZE: 8 });

function newRec(engine, a) {
  const key = keyOf(a.id), u = (label) => (hash32(engine.seed, key, label) % 10007) / 10006;
  return {
    key, id: a.id, host: a, seen: 0,
    x: a.x, z: a.z, hx: 0, hz: -1, speed: 0, r: a.r || NPC.body_m, pace: a.pace || 1.35, kind: K.UNKNOWN,
    // Seeded, a little of their own: how long they will stand for something, how much they want
    // company, and when in each cycle they look and think (so everyone does not at once).
    trait: { patience: 0.8 + 0.4 * u("patience"), social: 0.7 + 0.6 * u("social"), phase: u("phase") },
    cmd: { hold: false, pace: 1, side: 0, goto: null, why: "travel", state: "travel", brake: false, abort: false, hurry: false },
    act: null, intent: new Float32Array(INTENT.SIZE),
    scan: { n: 0, x: new Float32Array(SAMPLES), z: new Float32Array(SAMPLES), kind: new Uint8Array(SAMPLES), L: new Float32Array(SAMPLES), R: new Float32Array(SAMPLES),
      hx: 0, hz: -1, blockAt: -1, cross0: -1, cross1: -1, crossLegal: true, crossShut: false, narrow0: -1, narrow1: -1, end: Infinity },
    still: 0, waited: 0, movedSinceWait: 0, lastX: a.x, lastZ: a.z,
    stall: null, lastReroute: -Infinity, retryAt: 0, retries: 0, passSide: null, crossSide: 0, tried: new Map(), lastSocial: -Infinity,
    nextAware: 0, nextReview: 0, firstSeen: 0, queueOf: null, deferred: new Map(),
  };
}

export class Engine {
  //: ``classify(x, z)`` -> KIND. The host's own: ``reroute(agent, {x, z, hard, why})`` ->
  //: "changed" | "same" | "none" (another way round that point over the city's streets);
  //: ``alternatives(agent)`` -> other places that would do, best first; ``setDestination(agent,
  //: place)`` -> whether it took it; ``occupancy(place)`` -> {inside, capacity, open}; ``tie(a,
  //: b)`` -> how well two know each other (0..1); ``context()`` -> {rain, event}; ``clock()`` ->
  //: ms, only for measuring how long deciding takes.
  constructor({ seed = "city", classify, reroute = null, alternatives = null, setDestination = null, occupancy = null, tie = null, context = null, clock = null } = {}) {
    this.seed = seed; this.map = new GroundMap(classify || (() => K.OPEN));
    this.host = { reroute, alternatives, setDestination, occupancy, tie, context, clock };
    this.recs = new Map(); this.order = null; this.hash = new Map(); this.vehicles = [];
    this.reserved = new Map(); this.pairs = new Map(); this.doors = new Map(); this.queues = new Map(); this.entering = new Map(); this.passages = [];
    this.congestion = new Map(); this.congestionAt = -Infinity;
    this.now = 0; this.tick = 0; this.ctx = null;
    this.counts = new Map(); this.times = { aware: [], review: [] };
    this.life = {};
  }
  count(name, n = 1) { this.counts.set(name, (this.counts.get(name) || 0) + n); }
  lifeCount(kind, state) { const row = this.life[kind] ||= {}; row[state] = (row[state] || 0) + 1; }

  // ---- the shared snapshot -------------------------------------------------------------------
  cellKey(x, z, size) { return (Math.floor(x / size) + 32768) * 65536 + (Math.floor(z / size) + 32768); }
  //: Everyone within ``rad`` of a point, in a fixed order (squares west to east, south to north;
  //: within a square by name): ``fn(rec)``; stops when it returns true.
  near(x, z, rad, fn) {
    const s = NPC.hash_m, x0 = Math.floor((x - rad) / s), x1 = Math.floor((x + rad) / s), z0 = Math.floor((z - rad) / s), z1 = Math.floor((z + rad) / s), r2 = rad * rad;
    for (let ix = x0; ix <= x1; ix += 1) for (let iz = z0; iz <= z1; iz += 1) {
      const list = this.hash.get((ix + 32768) * 65536 + (iz + 32768));
      if (!list) continue;
      for (let i = 0; i < list.length; i += 1) {
        const o = list[i], dx = o.x - x, dz = o.z - z;
        if (dx * dx + dz * dz <= r2 && fn(o) === true) return true;
      }
    }
    return false;
  }
  //: A vehicle's body over a point (with ``margin`` round it).
  vehicleOver(x, z, margin = 0.3, only = null) {
    for (const v of this.vehicles) {
      if (only && !only(v)) continue;
      const dx = x - v.x, dz = z - v.z;
      if (Math.abs(dx) > 12 || Math.abs(dz) > 12) continue;
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), along = dx * fx + dz * fz, across = dx * fz - dz * fx;
      if (Math.abs(along) <= (v.len || 4.5) / 2 + margin && Math.abs(across) <= (v.wid || 1.9) / 2 + margin) return v;
    }
    return null;
  }
  //: One step of the world: ``agents`` (each {id, x, z, speed, hx, hz, pace, r, ahead(m) -> [x,
  //: z] | null, remaining, dest, due, group, mayCrossRoad, signalHold}) and ``vehicles`` ({id, x,
  //: z, yaw, len, wid, speed, stillFor}). Afterwards ``command(id)`` is what each is to do.
  step(now, dt, agents, vehicles = []) {
    this.now = now; this.tick += 1; this.vehicles = vehicles;
    this.ctx = this.host.context ? this.host.context() : null;
    for (const a of agents) {
      const key = keyOf(a.id);
      let r = this.recs.get(key);
      if (!r) {
        r = newRec(this, a); this.recs.set(key, r); this.order = null;
        r.firstSeen = now; r.nextAware = now + r.trait.phase * NPC.aware_s; r.nextReview = now + r.trait.phase * NPC.review_s;
      }
      const moved = Math.hypot(a.x - r.lastX, a.z - r.lastZ);
      r.host = a; r.seen = this.tick; r.x = a.x; r.z = a.z; r.speed = a.speed || 0; r.pace = a.pace || 1.35; r.r = a.r || NPC.body_m;
      if (a.hx !== undefined && (a.hx || a.hz)) { r.hx = a.hx; r.hz = a.hz; }
      r.lastX = a.x; r.lastZ = a.z;
      if (r.speed < 0.1) r.still += dt; else r.still = 0;
      if (r.still > 0.5) r.movedSinceWait = 0; else r.movedSinceWait += moved;
      if (r.movedSinceWait > 6) r.waited = 0;
    }
    if (this.recs.size !== agents.length) for (const [key, r] of this.recs) if (r.seen !== this.tick) { this.drop(r); this.recs.delete(key); this.order = null; }
    if (!this.order) this.order = [...this.recs.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    this.hash.clear();
    for (const r of this.order) {
      const key = this.cellKey(r.x, r.z, NPC.hash_m);
      const list = this.hash.get(key);
      if (list) list.push(r); else this.hash.set(key, [r]);
    }
    if (this.reserved.size) for (const [key, res] of this.reserved) if (now > res.until) this.reserved.delete(key);
    if (this.pairs.size > 64) for (const [key, p] of this.pairs) if (now > p.until) this.pairs.delete(key);
    if (now - this.congestionAt >= NPC.congestion_every_s) this.measureCongestion(now);
    const clock = this.host.clock;
    for (const r of this.order) {
      if (now >= r.nextAware) {
        const t0 = clock ? clock() : 0;
        this.aware(r, dt);
        if (clock) this.time("aware", clock() - t0);
        r.nextAware = now + NPC.aware_s;
      }
      if (now >= r.nextReview) {
        const t0 = clock ? clock() : 0;
        this.review(r);
        if (clock) this.time("review", clock() - t0);
        r.nextReview = now + NPC.review_s * (0.67 + r.trait.phase);
      }
      this.constrain(r, dt);
    }
  }
  time(what, ms) { const list = this.times[what]; if (list.length < 200000) list.push(ms); }
  command(id) { return this.recs.get(keyOf(id))?.cmd || null; }
  rec(id) { return this.recs.get(keyOf(id)) || null; }
  drop(r) {
    this.end(r, "abort", "gone");
    for (const [key, res] of this.reserved) if (res.owner === r.key) this.reserved.delete(key);
    for (const d of this.doors.values()) if (d.owner === r.key) d.until = 0;
    if (r.queueOf) this.leaveQueue(r);
    if (r.admitted) { this.entering.get(r.admitted)?.delete(r.key); r.admitted = null; }
    if (r.pas) { r.pas.P.inside.delete(r.key); r.pas.P.wait[0].delete(r.key); r.pas.P.wait[1].delete(r.key); r.pas = null; }
  }
  //: Let in: counted against the place's room until they are through its door.
  admit(r, dest) {
    if (r.admitted === dest.id) return;
    r.admitted = dest.id;
    if (!this.entering.has(dest.id)) this.entering.set(dest.id, new Set());
    this.entering.get(dest.id).add(r.key);
  }
  roomIn(dest, occ) { return occ.capacity - occ.inside - (this.entering.get(dest.id)?.size || 0); }

  // ---- prediction (E) ------------------------------------------------------------------------
  //: Where someone will be in ``t`` seconds: on along their heading at their speed, as far as
  //: where they have said they will stop.
  predict(r, t, out = [0, 0]) {
    const I = r.intent, sx = I[INTENT.STOP_X], sz = I[INTENT.STOP_Z];
    let d = r.speed * t;
    if (sx === sx) d = Math.min(d, Math.hypot(sx - r.x, sz - r.z));
    out[0] = r.x + r.hx * d; out[1] = r.z + r.hz * d;
    return out;
  }
  //: How many stand about a point (within ``rad``), as a share of what fills it.
  crowdAt(x, z, rad = 2.5, but = null) {
    let n = 0;
    this.near(x, z, rad, (o) => { if (o !== but) n += 1; });
    return clamp(n / (Math.PI * rad * rad * 0.9), 0, 1);       // 0.9 a square metre: shoulder to shoulder
  }
  //: The way left open past those standing at a point, of ``width`` m of ground there.
  passageAt(x, z, width, but = null, extra = 0) {
    let taken = extra;
    this.near(x, z, 1.0, (o) => { if (o !== but && o.speed < 0.15) taken += o.r * 2 + 0.05; });
    return width - taken;
  }
  measureCongestion(now) {
    this.congestionAt = now;
    const C = this.congestion, s = NPC.congestion_cell_m;
    for (const c of C.values()) { c.n *= 0.6; c.slow *= 0.6; c.fresh = 0; c.freshSlow = 0; }
    for (const r of this.order) {
      const key = this.cellKey(r.x, r.z, s);
      let c = C.get(key);
      if (!c) C.set(key, c = { n: 0, slow: 0, fresh: 0, freshSlow: 0 });
      c.fresh += 1;
      // (Slow against their own pace, and not because they chose to stand: a queue is not a jam.)
      if (r.speed < 0.35 * r.pace && (!r.act || r.act.kind === "wait" || r.act.kind === "yield")) c.freshSlow += 1;
    }
    for (const [key, c] of C) {
      c.n += 0.4 * c.fresh; c.slow += 0.4 * (c.fresh ? c.freshSlow / c.fresh : 0);
      if (c.n < 0.05 && !c.fresh) C.delete(key);
    }
  }
  //: A jam at a point: {n (people in its 8 m square, smoothed), slow (the share of them held up)}.
  jamAt(x, z) {
    const c = this.congestion.get(this.cellKey(x, z, NPC.congestion_cell_m));
    return c && c.n >= NPC.jam_n && c.slow >= NPC.jam_slow ? c : null;
  }
  occupancyOf(dest) { return (dest && this.host.occupancy && this.host.occupancy(dest)) || null; }

  // ---- reservations (V3) ---------------------------------------------------------------------
  spotKey(x, z) { return this.cellKey(x, z, 0.5); }
  reservedBy(x, z, but = null) {
    const res = this.reserved.get(this.spotKey(x, z));
    return res && res.owner !== but && this.now <= res.until ? res.owner : null;
  }
  reserve(x, z, r, seconds = NPC.reserve_s) { this.reserved.set(this.spotKey(x, z), { owner: r.key, until: this.now + seconds }); }
  release(x, z, r) { const key = this.spotKey(x, z), res = this.reserved.get(key); if (res && res.owner === r.key) this.reserved.delete(key); }

  // ---- the validator (D) ---------------------------------------------------------------------
  //: Whether ``r`` may do ``kind`` (stop, wait, yield, watch, sit, talk, queue, abort) at a spot:
  //: {ok} or {ok: false, reason}.
  validate(r, kind, x = r.x, z = r.z, { forced = false } = {}) {
    const need = NEEDS[kind];
    if (need === undefined) return { ok: true };
    const k = this.map.kindAt(x, z);
    if (NOSTOP[k]) return { ok: false, reason: `no_${kind}_on_${KIND_NAME[k]}` };
    const width = this.map.widthAt(x, z), can = affordances(k, width, this.crowdAt(x, z, 2.5, r), this.ctx);
    if (!(can & need) && !forced) return { ok: false, reason: `no_${kind}_on_${KIND_NAME[k]}${width < NPC.two_abreast_m ? "_narrow" : ""}` };
    const taken = this.reservedBy(x, z, r.key);
    if (taken) return { ok: false, reason: "reserved" };
    // Standing here must leave the way open (unless there is nowhere else: ``forced``).
    if (!forced && kind !== "yield" && this.passageAt(x, z, width, r, r.r * 2) < NPC.min_passage_m) return { ok: false, reason: "blocks_passage" };
    return { ok: true, kind: k, width };
  }
  //: For the host's own stops (a word, a look at something, a wait): may this one stand here?
  mayStop(id, x, z, kind = "stop") {
    const r = this.rec(id);
    if (!r) { const k = this.map.kindAt(x, z); return NOSTOP[k] ? { ok: false, reason: `no_${kind}_on_${KIND_NAME[k]}` } : { ok: true }; }
    const v = this.validate(r, kind, x, z);
    this.count(v.ok ? "validated" : `refused:${v.reason}`);
    return v;
  }
  //: A straight walk between two points over ground walked on foot (no roadway, no wall).
  walkable(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.5));
    for (let i = 1; i <= n; i += 1) if (!FOOT[this.map.kindAt(ax + (bx - ax) * i / n, az + (bz - az) * i / n)]) return false;
    return true;
  }
  //: Someone standing on the straight walk between two points (not ``r``).
  bodyBetween(r, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    if (l2 < 0.04) return false;
    return this.near((ax + bx) / 2, (az + bz) / 2, Math.sqrt(l2) / 2 + 0.6, (o) => {
      if (o === r || !(o.cmd.hold || o.speed < 0.15)) return false;
      const t = clamp(((o.x - ax) * dx + (o.z - az) * dz) / l2, 0, 1);
      return Math.hypot(o.x - ax - dx * t, o.z - az - dz * t) < r.r + o.r + 0.05;
    });
  }
  //: The nearest place to stand for ``kind`` from a point, that ``r`` can walk straight to: by
  //: the wall rather than the kerb, not taken, leaving the way open. {x, z} or null.
  findSpot(r, kind, x = r.x, z = r.z, reach = NPC.spot_reach_m, from = null, lane = null, anyWalk = false) {
    const offs = spotOffsets(reach);
    let best = null, bestScore = Infinity;
    for (let i = 0; i < offs.length; i += 1) {
      const o = offs[i];
      if (o.d - 1.4 > bestScore) break;                           // nothing further can score better (a wall's side is worth up to 1.4)
      const sx = (Math.floor(x / 0.5) + o.i + 0.5) * 0.5, sz = (Math.floor(z / 0.5) + o.j + 0.5) * 0.5;
      if (!STAND[this.map.kindAt(sx, sz)]) continue;
      // (Asked to make way for someone: not back into their way.)
      if (r.aside && this.now < r.aside.until && inWay(r.aside, sx, sz)) continue;
      if (lane && inWay(lane, sx, sz)) continue;
      if (!this.validate(r, kind, sx, sz).ok) continue;
      if (this.near(sx, sz, 0.55, (p) => p !== r && p.speed < 0.15)) continue;
      const fx = from ? from.x : r.x, fz = from ? from.z : r.z;
      if (!anyWalk && (!this.walkable(fx, fz, sx, sz) || this.bodyBetween(r, fx, fz, sx, sz))) continue;
      // By a wall is better than out in the way; by the kerb is worse.
      let score = o.d;
      for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
        const nk = this.map.kindAt(sx + dx, sz + dz);
        if (nk === K.BLOCKED) score -= 0.35; else if (ROADLIKE[nk]) score += 0.9; else if (nk === K.DOORWAY) score += 1.5;
      }
      // Where a crossing comes up onto the pavement is where people coming over it need to step:
      // waited beside it, not in it.
      if (this.landing(sx, sz)) score += 2.5;
      if (this.ctx?.rain > 0.5 && this.map.kindAt(sx, sz) !== K.SIDEWALK) score += 0.5;
      if (score < bestScore) { bestScore = score; best = { x: sx, z: sz }; }
    }
    return best;
  }
  //: Whether a square is where a crosswalk meets the pavement (within a pace and a half of it,
  //: square on): the landing people step up onto.
  landing(x, z) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let m = 0.5; m <= 2; m += 0.5) {
        const k = this.map.kindAt(x + dx * m, z + dz * m);
        // (The same in front of a door: where people come out.)
        if (k === K.CROSSWALK && m <= 1.5) return 1;
        if (k === K.DOORWAY) return 2;
        if (!FOOT[k]) break;
      }
    }
    return 0;
  }
  //: Someone stuck behind ``o`` (who is standing by choice) asks them to make way: they give up
  //: the place and find another out of the asker's way.
  askAside(r, o) {
    if (!o.act || o.act.kind === "queue" || (o.aside && this.now < o.aside.until && o.aside.by === r.key)) return false;
    const S = r.scan;
    o.aside = { until: this.now + 8, x: r.x, z: r.z, hx: S.hx, hz: S.hz, by: r.key };
    this.count("asked_aside");
    return true;
  }
  //: A place for two to stand together that both can reach, with room: {a: {x, z}, b: {x, z}} or
  //: null (then they put it off).
  meetingPlace(a, b) {
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    const first = this.findSpot(a, "talk", mx, mz, NPC.meet_reach_m);
    if (!first) return null;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const sx = first.x + dx, sz = first.z + dz;
      if (!STAND[this.map.kindAt(sx, sz)] || !this.validate(b, "talk", sx, sz).ok) continue;
      if (this.near(sx, sz, 0.55, (p) => p !== a && p !== b && p.speed < 0.15)) continue;
      // Both standing there, the way must still be open.
      if (this.passageAt(first.x, first.z, this.map.widthAt(first.x, first.z), a, a.r * 2 + b.r * 2 + 0.05) < NPC.min_passage_m) continue;
      if (!this.walkable(b.x, b.z, sx, sz) || !this.walkable(a.x, a.z, first.x, first.z)) continue;
      return { a: first, b: { x: sx, z: sz } };
    }
    return null;
  }

  // ---- goals and utility (B) -----------------------------------------------------------------
  //: How pressed: 0.3 with a minute in hand, 1 three minutes late; 0.3 with no time to be anywhere.
  urgencyOf(r) {
    const a = r.host;
    if (!Number.isFinite(a.due) || !(a.remaining >= 0)) return 0.3;
    const eta = a.remaining / Math.max(0.5, r.pace), slack = a.due - this.now;
    return clamp(0.3 + 0.7 * (eta - slack + 60) / 240, 0.05, 1);
  }
  //: The eight factors of a thing ``r`` might do, each 0..1.
  factors(r, kind, d = {}) {
    const urgency = this.urgencyOf(r), current = r.act?.kind === kind || (!r.act && kind === "travel") ? 1 : 0;
    const crowd = d.spot ? this.crowdAt(d.spot.x, d.spot.z, 2.5, r) : 0;
    const walk = d.spot ? Math.hypot(d.spot.x - r.x, d.spot.z - r.z) : 0;
    const base = { need: 0, urgency, opportunity: 0, relationship: 0, cost: clamp(walk / 12, 0, 1), feasibility: d.feasible === false ? 0 : 1, continuity: current, risk: crowd };
    switch (kind) {
      case "travel": base.need = r.host.dest || r.host.remaining > 0 ? 1 : 0.2; base.cost = clamp((r.host.remaining || 0) / 600, 0, 1); base.risk = 0; break;
      case "talk": {
        const since = (this.now - r.lastSocial) / 600;
        base.need = clamp(0.25 * r.trait.social + 0.5 * clamp(since, 0, 1) * r.trait.social, 0, 1);
        base.opportunity = 1; base.relationship = clamp(d.bond || 0, 0, 1);
        base.risk = Math.max(crowd, this.ctx?.rain || 0);
        break;
      }
      case "sit": base.need = clamp(r.host.tired || 0, 0, 1); base.opportunity = 1; base.risk = this.ctx?.rain || 0; break;
      case "watch": base.need = 0.5; base.opportunity = clamp(d.draw ?? 0.6, 0, 1); break;
      case "wait": case "yield": base.need = 1; base.risk = 0; break;
      case "queue": base.need = 1; base.opportunity = 1; base.cost = clamp((d.ahead || 0) / NPC.queue_most, 0, 1); break;
      case "substitute": base.need = 1; base.opportunity = 1; base.cost = clamp((d.extra_m || 0) / 400, 0, 1); break;
      default: base.need = 0.2;
    }
    return base;
  }
  score(r, kind, d) { return utility(kind, this.factors(r, kind, d)); }

  // ---- one life for every action (F) ---------------------------------------------------------
  //: PROPOSE -> VALIDATE -> SCORE -> PLAN -> EXECUTE. ``p``: {kind, spot, ...}. The hard rules
  //: first; then it must be worth more than what is being done, by that thing's commitment, and
  //: not inside its least duration (unless ``p.must``: what is being done cannot go on).
  propose(r, p) {
    this.lifeCount(p.kind, "propose");
    const spot = p.spot || { x: r.x, z: r.z };
    const v = this.validate(r, p.kind, spot.x, spot.z, { forced: p.forced });
    if (!v.ok) { this.lifeCount(p.kind, "invalid"); this.count(`refused:${v.reason}`); return { ok: false, reason: v.reason }; }
    this.lifeCount(p.kind, "validate");
    const u = this.score(r, p.kind, p);
    this.lifeCount(p.kind, "score");
    const cur = r.act;
    if (cur && !p.must) {
      if (this.now < cur.minUntil) { this.lifeCount(p.kind, "held_off"); return { ok: false, reason: "committed" }; }
      if (u < cur.u + NPC.commit[cur.kind]) { this.lifeCount(p.kind, "not_better"); return { ok: false, reason: "not_better" }; }
    } else if (!cur && !p.must && u < NPC.interrupt) { this.lifeCount(p.kind, "not_worth"); return { ok: false, reason: "not_worth_stopping_for" }; }
    if (cur) this.end(r, "replan", "replaced");
    // PLAN: the place is theirs for as long as they are on their way to it or in it.
    this.reserve(spot.x, spot.z, r, Math.max(NPC.reserve_s, p.for_s || 0));
    this.lifeCount(p.kind, "plan");
    r.act = { kind: p.kind, state: "execute", t0: this.now, minUntil: this.now + (p.min_s ?? NPC.min_s[p.kind] ?? 0), until: this.now + (p.for_s ?? Infinity), u, spot, p, arrived: false };
    this.lifeCount(p.kind, "execute");
    return { ok: true, u };
  }
  //: COMPLETE, REPLAN or ABORT: the action over, its place given up.
  end(r, how, why = "") {
    const act = r.act;
    if (!act) return;
    this.lifeCount(act.kind, how);
    if (why) this.count(`${act.kind}:${how}:${why}`);
    this.release(act.spot.x, act.spot.z, r);
    if (act.kind === "queue") this.leaveQueue(r);
    if (act.kind === "talk") r.lastSocial = this.now;
    r.act = null;
  }
  //: MONITOR: is the action done, or can it not go on?
  monitor(r) {
    const act = r.act;
    if (!act) return;
    this.lifeCount(act.kind, "monitor");
    const now = this.now, at = Math.hypot(act.spot.x - r.x, act.spot.z - r.z);
    if (!act.arrived && at < 0.3) act.arrived = true;
    // The place kept while they are on their way to it and in it.
    this.reserve(act.spot.x, act.spot.z, r);
    // On the way there and it has been taken, or cannot be reached: plan again.
    if (!act.arrived && !act.p.slot && act.kind !== "queue" && this.near(act.spot.x, act.spot.z, 0.45, (o) => o !== r && o.speed < 0.15)) { this.end(r, "replan", "spot_taken"); return; }
    if (!act.arrived && !act.p.slot && act.kind !== "queue" && now - act.t0 > 20) { this.end(r, "replan", "spot_unreached"); return; }
    if (now >= act.until) { this.end(r, "complete", "time"); return; }
    switch (act.kind) {
      case "yield": {
        const o = this.recs.get(act.p.to);
        if (!o) { this.end(r, "complete", "they_left"); return; }
        if (now < act.minUntil) return;
        const dx = o.x - r.x, dz = o.z - r.z, d = Math.hypot(dx, dz), S = r.scan;
        // They have gone by (behind, along the way this one is going), are far off, or have
        // stopped themselves: on.
        if (dx * S.hx + dz * S.hz < -0.4 || d > 16) { this.end(r, "complete", "passed"); return; }
        if (o.still > 4 && o.act) { this.end(r, "complete", "they_stopped"); return; }
        if (now - act.t0 > NPC.yield_max_s) { this.end(r, "complete", "waited_enough"); return; }
        return;
      }
      case "talk": {
        const o = this.recs.get(act.p.with);
        if (!o || o.act?.kind !== "talk") { if (now >= act.minUntil || !o) this.end(r, "complete", "they_left"); }
        return;
      }
      case "queue": {
        const q = this.queues.get(act.p.dest);
        if (!q || !q.list.includes(r.key)) { this.end(r, "abort", "queue_gone"); return; }
        return;
      }
      case "wait": {
        // What they waited for is looked at again by whoever set them waiting (the gate, the
        // recovery loop): here only that the place is still one to wait in.
        if (act.arrived && NOSTOP[this.map.kindAt(r.x, r.z)]) this.end(r, "replan", "not_a_place_to_wait");
        return;
      }
      default:
    }
  }

  // ---- looking ahead along the way -----------------------------------------------------------
  //: The next dozen metres of ``r``'s way, a point a metre: the ground, how far it is clear to
  //: the left and right, where a roadway is crossed (and whether that is lawful and open),
  //: where the way is blocked, where it is too narrow for two.
  scan(r) {
    const S = r.scan, a = r.host, map = this.map;
    S.n = 0; S.blockAt = -1; S.cross0 = -1; S.cross1 = -1; S.crossLegal = true; S.crossShut = false; S.narrow0 = -1; S.narrow1 = -1; S.end = Infinity;
    if (!a.ahead) return S;
    let prev = a.ahead(0);
    if (!prev) return S;
    const one = a.ahead(NPC.sample_m);
    if (one && (one[0] !== prev[0] || one[1] !== prev[1])) { const d = Math.hypot(one[0] - prev[0], one[1] - prev[1]); S.hx = (one[0] - prev[0]) / d; S.hz = (one[1] - prev[1]) / d; }
    else { S.hx = r.hx; S.hz = r.hz; }
    let hx = S.hx, hz = S.hz, inRoad = false;
    for (let i = 0; i < SAMPLES; i += 1) {
      const m = i * NPC.sample_m, p = i === 0 ? prev : a.ahead(m);
      if (!p) { S.end = m - NPC.sample_m; break; }
      if (i > 0) { const d = Math.hypot(p[0] - prev[0], p[1] - prev[1]); if (d > 1e-6) { hx = (p[0] - prev[0]) / d; hz = (p[1] - prev[1]) / d; } else { S.end = m - NPC.sample_m; break; } }
      const k = map.kindAt(p[0], p[1]);
      S.x[i] = p[0]; S.z[i] = p[1]; S.kind[i] = k; S.n = i + 1;
      if (k === K.BLOCKED && S.blockAt < 0) { S.blockAt = m; if (inRoad) S.crossShut = true; }
      if (ROADLIKE[k]) {
        if (S.cross0 < 0) {
          // Where the roadway begins, to a quarter of a metre.
          let lo = Math.max(0, m - NPC.sample_m);
          if (i > 0) for (let q = lo + 0.25; q < m; q += 0.25) { const e = a.ahead(q); if (e && ROADLIKE[map.kindAt(e[0], e[1])]) break; lo = q; }
          S.cross0 = i === 0 ? 0 : lo; inRoad = true;
        }
        if (inRoad && k !== K.CROSSWALK && !a.mayCrossRoad) S.crossLegal = false;
        // (On a crossing the room either side is the crossing's own width.)
        const over = a.mayCrossRoad ? ROADLIKE : CROSSING;
        S.R[i] = map.free(p[0], p[1], -hz, hx, NPC.lateral_m, over); S.L[i] = map.free(p[0], p[1], hz, -hx, NPC.lateral_m, over);
      } else {
        if (inRoad && S.cross1 < 0) {
          // Where the roadway ends, to a quarter of a metre.
          let hi = m;
          for (let q = m - 0.25; q > m - NPC.sample_m; q -= 0.25) { const e = a.ahead(q); if (!e || ROADLIKE[map.kindAt(e[0], e[1])]) break; hi = q; }
          S.cross1 = hi; inRoad = false;
        }
        if (FOOT[k]) {
          // Right of the way they go is (-hz, hx) turned the page's way: x east, z south.
          S.R[i] = map.free(p[0], p[1], -hz, hx, NPC.lateral_m, FOOT);
          S.L[i] = map.free(p[0], p[1], hz, -hx, NPC.lateral_m, FOOT);
          // (A doorway is narrow and is not a passage: it has its own turn-taking.)
          if (S.L[i] + S.R[i] < NPC.two_abreast_m && k !== K.DOORWAY) { if (S.narrow0 < 0) S.narrow0 = m; S.narrow1 = m; }
        } else S.L[i] = S.R[i] = 0;
      }
      prev = p;
    }
    // A crossing that runs on past what was looked at: followed to its far kerb.
    if (inRoad && S.cross1 < 0) {
      for (let m = SAMPLES * NPC.sample_m; m <= 60; m += NPC.sample_m) {
        const p = a.ahead(m);
        if (!p) break;
        const k = map.kindAt(p[0], p[1]);
        if (k === K.BLOCKED) { S.crossShut = true; break; }
        if (!ROADLIKE[k]) {
          let hi = m;
          for (let q = m - 0.25; q > m - NPC.sample_m; q -= 0.25) { const e = a.ahead(q); if (!e || ROADLIKE[map.kindAt(e[0], e[1])]) break; hi = q; }
          S.cross1 = hi; break;
        }
        if (k !== K.CROSSWALK && !a.mayCrossRoad) S.crossLegal = false;
      }
      if (S.cross1 < 0) S.cross1 = 60;
    }
    return S;
  }
  //: The clear ground left and right of ``r``'s way over its next ``upTo`` metres (the least of
  //: each): [left, right].
  room(r, upTo = 3) {
    const S = r.scan;
    let L = NPC.lateral_m, R = NPC.lateral_m, any = false;
    const road = ROADLIKE[S.kind[0]] === 1;
    for (let i = 0; i < S.n && i * NPC.sample_m <= upTo; i += 1) {
      // (On a crossing: the crossing's own room. On the pavement: the pavement's.)
      if (road ? !ROADLIKE[S.kind[i]] : !FOOT[S.kind[i]]) continue;
      any = true;
      if (S.L[i] < L) L = S.L[i];
      if (S.R[i] < R) R = S.R[i];
    }
    return any ? [L, R] : [0, 0];
  }

  // ---- being aware: two to five times a second -----------------------------------------------
  aware(r, dt) {
    const c = r.cmd, S = this.scan(r), now = this.now;
    this.monitor(r);
    c.hold = false; c.pace = 1; c.goto = null; c.abort = false; c.hurry = false; c.why = "travel"; c.state = "travel";
    const [L, R] = this.room(r, 3), here = this.map.kindAt(r.x, r.z);
    r.kind = here;
    const inRoad = ROADLIKE[here] === 1;
    let side = clamp(inRoad && r.crossSide ? r.crossSide : Math.min(NPC.keep_right_m, R - r.r - 0.1), -Math.max(0, L - r.r - 0.05), Math.max(0, R - r.r - 0.05));
    if (r.waited > 0 || (r.act && (r.act.kind === "yield" || r.act.kind === "wait"))) r.waited += NPC.aware_s;

    // Something being done that is not the walk: go to its place and stand there.
    // On the way to a place to stand and not getting there (someone stands between): another place.
    if (r.act && !r.act.arrived && r.act.kind !== "queue" && !r.act.p.slot && r.still > 1.2 && now - (r.act.repicked ?? r.act.t0) > 1.5 && !inRoad) {
      r.act.repicked = now;
      const kind = r.act.kind === "yield" || r.act.kind === "abort" ? "wait" : r.act.kind;
      const spot = this.findSpot(r, kind, r.x, r.z, NPC.spot_reach_m, null, r.act.p.lane || null);
      if (spot) { this.release(r.act.spot.x, r.act.spot.z, r); r.act.spot = spot; this.reserve(spot.x, spot.z, r); this.count("spot_repicked"); }
    }
    if (r.act && r.aside && now < r.aside.until && !r.aside.done && r.act.p.slot && !r.act.arrived && inWay(r.aside, r.x, r.z)) {
      // On their way to a place in a line and standing in someone's way: straight to it, close by them.
      r.aside.done = true; r.squeezeUntil = now + 6;
    }
    if (r.act && r.aside && now < r.aside.until && !r.aside.done && r.act.kind !== "queue" && !r.act.p.slot && (inWay(r.aside, r.act.spot.x, r.act.spot.z) || inWay(r.aside, r.x, r.z))) {
      // Asked to make way: another place, out of theirs (found below, by whatever set them here).
      const kind = r.act.kind, p = r.act.p;
      r.aside.done = true;
      const spot = this.findSpot(r, kind === "yield" || kind === "abort" ? "wait" : kind);
      if (spot) { this.release(r.act.spot.x, r.act.spot.z, r); r.act.spot = spot; r.act.arrived = false; this.reserve(spot.x, spot.z, r); this.count("made_way"); void p; }
      else {
        // Nowhere beside: back along their own way, out of the other's.
        const back = r.host.ahead ? r.host.ahead(-2.5) : null;
        if (back && STAND[this.map.kindAt(back[0], back[1])]) { this.release(r.act.spot.x, r.act.spot.z, r); r.act.spot = { x: back[0], z: back[1] }; r.act.arrived = false; r.act.p.m = -1; this.count("backed_off"); }
      }
    }
    if (r.act) {
      const act = r.act, at = Math.hypot(act.spot.x - r.x, act.spot.z - r.z);
      c.state = act.kind; c.why = act.p.why || act.kind;
      if (at > 0.25 && !inRoad) c.goto = this.toward(r, act.spot, act.p.m || 0); else if (!inRoad) c.hold = true;
      if (act.kind === "abort") c.abort = true;
      // Whoever set them waiting looks again whether they still must.
      if (act.kind === "wait" && act.p.gate) this.gateAgain(r, S);
      else if (act.kind === "wait" && act.p.passage) this.passageAgain(r, S);
      else if (act.kind === "wait" && act.p.way) this.blockedAgain(r, S);
      else if (act.kind === "wait" && act.p.cause !== undefined && now >= r.retryAt) this.end(r, "complete", "try_again");
      if (act.kind === "queue") this.queueStep(r);
      if (r.act) { this.say(r, side); return; }
      c.hold = false; c.goto = null; c.state = "travel"; c.why = "travel";
    }

    // The walk. In a roadway: on over, whatever else (nobody stands there).
    let gate = null;
    if (inRoad && r.retreat && now < r.retreat.until) {
      // Going back to the kerb they came from: all the way, not turned round again half way.
      c.goto = r.retreat; c.why = "back to the kerb"; c.state = "retreat"; this.say(r, side); return;
    }
    if (!inRoad && r.retreat) r.retreat = null;
    if (inRoad) {
      c.why = "crossing";
      c.hurry = Boolean(this.trafficNear(r, 25));
      if (c.hurry) c.pace = NPC.late_pace;
      // The way over shut in front of them (a trench dug, a car stopped across it): not stood in
      // front of, in the roadway -- another way from here, or back to the kerb they came from.
      const shut = (!r.host.wayTrusted && S.blockAt >= 0 && S.blockAt <= 3) || this.vehicleOver(r.x + S.hx * 1.2, r.z + S.hz * 1.2, r.r + 0.1, (v) => !(v.speed > 0.5) && (v.stillFor || 0) > 3);
      if ((shut || r.still > NPC.stall_s * 2) && this.escape(r, S)) { this.say(r, side); return; }
    } else {
      // The way shut ahead (a block that will not move): another way.
      // (Unless the host vouches for its ways -- ``wayTrusted``: a walk that ends at a door inside a
      // building's outline is not a wall across the pavement.)
      if (!r.host.wayTrusted && S.blockAt >= 0 && S.blockAt <= 6 && (S.cross0 < 0 || S.blockAt < S.cross0)) {
        if (this.stuck(r, "static", S.x[Math.min(S.n - 1, Math.round(S.blockAt))], S.z[Math.min(S.n - 1, Math.round(S.blockAt))])) { this.say(r, side); return; }
      }
      // A roadway to cross: only when it is lawful, open, clear to the far kerb, and the far kerb
      // has room to step up onto.
      gate = this.gate(r, S);
      if (gate && !gate.go) { this.waitFor(r, S, gate); this.say(r, side); return; }
      if (gate?.side !== undefined) { r.crossSide = gate.side; side = gate.side; }
      else if (S.cross0 < 0) r.crossSide = 0;
      // The place they are going: its door, its queue, whether it has room.
      if (this.arriving(r, S)) { this.say(r, side); return; }
    }

    // A stretch too narrow for two: one way at a time, and their turn waited for at its mouth.
    if (!inRoad && this.passage(r, S)) { this.say(r, side); return; }
    // A vehicle standing on the pavement in the way (half up the kerb, across a drive): round
    // it on whichever side there is pavement left; none, and it is a block like any other.
    if (!inRoad && this.vehicles.length) {
      const round = this.roundVehicle(r, S, side);
      if (round === null) { if (this.stuck(r, "static", r.x + S.hx * 2, r.z + S.hz * 2, "vehicle_on_pavement")) { this.say(r, side); return; } }
      else if (round !== undefined) { side = round; c.why = "round the van"; }
    }
    // Everyone else: who stands in the way, who comes the other way, who goes the same way slower.
    const B = this.bodies(r, S);
    if (B.stat) {
      const pass = this.passSide(r, B.stat, L, R, inRoad);
      if (pass === null) {
        // No way round: brake; the recovery loop decides whether to wait or find another way.
        // (Up to them, not stopped metres short: out of a passage's mouth, off a crossing.)
        c.pace = B.stat.ahead < r.r + B.stat.o.r + 0.9 ? 0 : Math.min(1, (B.stat.ahead - r.r - B.stat.o.r - 0.5) / 1.5);
        c.why = "blocked";
        r.blocker = B.stat.o.key;
        if (c.pace === 0) this.askAside(r, B.stat.o);
      } else { side = pass; c.why = "passing"; }
    }
    if (B.onc) {
      // (In a roadway nobody gives way by standing: each to their own right, and on.)
      const res = inRoad ? this.keepRight(r, L, R) : this.negotiate(r, B.onc, S, L, R);
      if (res.yieldAt) {
        const ok = this.propose(r, { kind: "yield", spot: res.yieldAt, to: B.onc.o.key, must: true, forced: true, why: "giving way" });
        if (ok.ok) { r.act.p.m = res.yieldAt.m || 0; c.goto = Math.hypot(res.yieldAt.x - r.x, res.yieldAt.z - r.z) > 0.25 ? this.toward(r, res.yieldAt, res.yieldAt.m || 0) : null; c.hold = !c.goto; c.state = "yield"; c.why = "giving way"; this.say(r, side); return; }
      } else if (res.side !== undefined && !B.stat) { side = res.side; c.why = "keeping right"; }
      if (res.stuck && this.stuck(r, "agents", B.onc.o.x, B.onc.o.z)) { this.say(r, side); return; }
    }
    if (B.lead && !B.stat) {
      // Someone slower ahead the same way: round them where there is room and nobody coming,
      // else at their pace.
      const o = B.lead.o, gap = B.lead.ahead - r.r - o.r;
      const want = this.sideNow(r) + B.lead.lat - (o.r + r.r + NPC.clear_m);
      if (want > -(L - r.r - 0.05) && !B.onc && !inRoad && o.speed < 0.92 * r.pace * c.pace * (this.urgencyOf(r) > 0.75 ? NPC.late_pace : 1)) { side = want; c.why = "overtaking"; }
      else if (gap < 1.2) c.pace = Math.min(c.pace, clamp((o.speed / r.pace) * (gap < 0.5 ? 0.6 : 1), 0, 1));
    }
    // With their own (a household, friends walking together): abreast where there is room for it,
    // one behind the other where there is not.
    if (r.host.group != null && !inRoad) side = this.formation(r, side, L, R);
    // How fast: late, quicker; in a crowd, slower; in the rain, a little quicker.
    const urgency = this.urgencyOf(r);
    if (urgency > 0.75) c.pace *= 1 + (NPC.late_pace - 1) * (urgency - 0.75) / 0.25;
    const crowd = this.crowdAt(r.x + S.hx * 1.5, r.z + S.hz * 1.5, 2, r);
    if (crowd > 0.25) c.pace *= 1 - NPC.crowd_slow * clamp((crowd - 0.25) / 0.5, 0, 1);
    if (this.ctx?.rain > 0.5) c.pace *= 1.08;
    if (B.minSide <= B.maxSide) side = clamp(side, B.minSide, B.maxSide);
    c.side = side;
    // Not getting anywhere while meaning to: the recovery loop.
    this.recover(r, S, inRoad);
    this.say(r, c.side);
  }
  //: The next point to walk to on the way to a place to stand: the place itself when it is a
  //: straight walk; else along their own way (back, ``m`` < 0, or on) until it is.
  toward(r, spot, m = 0) {
    if (this.walkable(r.x, r.z, spot.x, spot.z)) return spot;
    const p = r.host.ahead ? r.host.ahead(m < 0 ? -1.5 : 1.5) : null;
    return p ? { x: p[0], z: p[1] } : spot;
  }
  //: What they mean to do, for everyone else (INTENT), and the side given to the host.
  say(r, side) {
    const c = r.cmd, I = r.intent, S = r.scan, now = this.now, G = r.gov ||= { side: 0, dir: 0, turned: -Infinity, at: now, hold: false, since: -Infinity };
    // The governor: whatever was decided above leaves here, and leaves steady. A side moves at a
    // walking sidestep's pace and, once moving one way, does not turn back for a while -- so two
    // rules pulling opposite ways a frame apart can never show as a body swinging side to side.
    // A stand, once begun, lasts a moment; so does going on. (In a roadway there is no stand.)
    {
      const dt = Math.min(1, Math.max(0, now - G.at)); G.at = now;
      let step = clamp(side - G.side, -NPC.side_ms * dt, NPC.side_ms * dt);
      const dir = step > 1e-4 ? 1 : step < -1e-4 ? -1 : 0;
      // (A turn back is a small one made while walking: stood still, or sent well over to the
      // other side for a new reason, it is a new step, not a swing.)
      if (dir && G.dir && dir !== G.dir && now - G.turned < NPC.side_turn_s && r.speed > 0.3 && Math.abs(side - G.side) < 0.6) { step = 0; this.count("governed:side_turn"); }
      else if (dir && dir !== G.dir) { G.dir = dir; G.turned = now; }
      G.side += step; side = G.side;
      const road = ROADLIKE[r.kind] === 1;
      let hold = c.hold && !road;
      if (hold !== G.hold) {
        if (now - G.since < (G.hold ? NPC.hold_min_s : NPC.go_min_s) && !road && !(hold && c.goto === null && r.act)) { hold = G.hold; this.count("governed:stop_go"); }
        else { G.hold = hold; G.since = now; }
      }
      // (Kept standing by the governor a moment longer: only where they may stand.)
      c.hold = hold && !NOSTOP[r.kind];
    }
    if (c.hold || r.act) r.meantSince = this.now;
    c.side = side;
    I[INTENT.HX] = S.hx; I[INTENT.HZ] = S.hz; I[INTENT.SPEED] = c.hold ? 0 : r.pace * c.pace; I[INTENT.SIDE] = side;
    const stop = c.goto || (c.hold ? r : null);
    I[INTENT.STOP_X] = stop ? stop.x : NaN; I[INTENT.STOP_Z] = stop ? stop.z : NaN;
    I[INTENT.PRIORITY] = this.urgencyOf(r) + Math.floor(r.waited / NPC.wait_class_s);
    I[INTENT.YIELDING] = r.act?.kind === "yield" ? 1 : 0;
  }
  //: Who matters to ``r``'s next few metres: the nearest standing in the way, the nearest coming
  //: the other way, the nearest going the same way ahead.
  bodies(r, S) {
    const out = { stat: null, onc: null, lead: null, minSide: -Infinity, maxSide: Infinity };
    const mine = this.sideNow(r);
    const hx = S.hx, hz = S.hz, rx = -hz, rz = hx;
    this.near(r.x + hx * 4, r.z + hz * 4, 6, (o) => {
      if (o === r) return;
      const dx = o.x - r.x, dz = o.z - r.z, ahead = dx * hx + dz * hz, lat = dx * rx + dz * rz;
      if (ahead < -0.2 || ahead > 9) return;
      const reach = r.r + o.r, oh = o.scan.hx * hx + o.scan.hz * hz;
      // (Standing: by what they mean to do, not by having braked for a moment -- two who have
      // both braked for each other are still two coming at each other, with who goes to settle.)
      const standing = o.cmd.hold || o.intent[INTENT.SPEED] < 0.05 || (o.speed < 0.15 && o.act !== null);
      // Standing beside them: no stepping over into where they stand.
      if (standing && ahead > -0.5 && ahead < 0.7 && Math.abs(lat) >= reach * 0.7) {
        if (lat > 0) out.maxSide = Math.min(out.maxSide, mine + lat - reach - 0.08); else out.minSide = Math.max(out.minSide, mine + lat + reach + 0.08);
      }
      if (standing) {
        // In the way: within a body's width of the line they are walking.
        if (ahead < 4.5 && Math.abs(lat) < reach + NPC.clear_m && (!out.stat || ahead < out.stat.ahead)) out.stat = { o, ahead, lat };
      } else if (oh < -0.4) {
        if (Math.abs(lat) < 1.8 && (!out.onc || ahead < out.onc.ahead)) out.onc = { o, ahead, lat };
      } else if (oh > 0.4) {
        if (ahead > 0.1 && ahead < 2.5 && Math.abs(lat) < reach + 0.1 && (!out.lead || ahead < out.lead.ahead)) out.lead = { o, ahead, lat };
      }
    });
    return out;
  }
  //: A standing vehicle over the next few metres of the pavement they walk: undefined (none),
  //: the side (m right of their way) that clears it with pavement under it, or null (no way by).
  roundVehicle(r, S, side) {
    const a = r.host, still = (v) => !(v.speed > 0.5);
    const over = (off) => {
      for (let m = 0.5; m <= 6; m += 0.5) {
        const p = a.ahead(m), q = a.ahead(m + 0.3);
        if (!p || !q) return false;
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, x = p[0] - (q[1] - p[1]) / d * off, z = p[1] + (q[0] - p[0]) / d * off;
        const k = this.map.kindAt(x, z);
        if (ROADLIKE[k]) return false;                         // (the way goes on over a crossing: the gate's business)
        if (!FOOT[k]) return "wall";
        if (this.vehicleOver(x, z, r.r + 0.08, still)) return "vehicle";
      }
      return false;
    };
    const now = over(side);
    if (now !== "vehicle") { if (r.vehSide !== undefined && over(r.vehSide) === false && over(0) === "vehicle") return r.vehSide; r.vehSide = undefined; return undefined; }
    const tries = r.vehSide !== undefined ? [r.vehSide] : [];
    for (let o = 0.4; o <= 2.8; o += 0.4) tries.push(side + o, side - o);
    for (const off of tries) if (over(off) === false) { r.vehSide = off; return off; }
    return null;
  }
  //: Round someone standing in the way: the side to pass on (m right of the way), kept once
  //: chosen; null where there is no way round.
  passSide(r, b, L, R, inRoad) {
    const o = b.o, need = r.r + o.r + NPC.clear_m, ok = inRoad ? ROADLIKE : FOOT;
    const S = r.scan, hx = S.hx, hz = S.hz, rx = -hz, rz = hx, mine = this.sideNow(r);
    const at = (side) => {
      // (``off``: metres right of the way's own line; they stand ``mine`` right of it now.)
      const off = mine + b.lat + side * need;
      if (!inRoad && (off > R - r.r - 0.02 || off < -(L - r.r - 0.02))) return null;
      const px = r.x + hx * b.ahead + rx * (off - mine), pz = r.z + hz * b.ahead + rz * (off - mine);
      if (!ok[this.map.kindAt(px, pz)]) return null;
      if (this.near(px, pz, r.r + NPC.body_m, (p) => p !== r && p !== o && (p.speed < 0.15 || p.cmd.hold))) return null;
      if (this.vehicleOver(px, pz, r.r)) return null;
      return off;
    };
    const kept = r.passSide && r.passSide.id === o.key && this.now < r.passSide.until ? r.passSide.side : 0;
    const order = kept ? [kept, -kept] : Math.abs(b.lat) < 0.05 ? [1, -1] : b.lat < 0 ? [1, -1] : [-1, 1];
    for (const side of order) {
      const off = at(side);
      if (off !== null) { r.passSide = { id: o.key, side, until: this.now + NPC.pair_s }; return off; }
    }
    return null;
  }
  //: How far right of their way's line they are now (the host's own figure, or what was last asked).
  sideNow(r) { return r.host.side ?? r.cmd.side; }
  //: Two coming at each other. Room for both: each keeps to their own right, and that is that
  //: until they have passed. Room for one: who gives way is settled once for the pair, by the
  //: same rule from either side, and the one who does stands aside where there is room to.
  negotiate(r, b, S, L, R) {
    const o = b.o, key = pairKey(r.key, o.key), now = this.now;
    let p = this.pairs.get(key);
    if (!p || now > p.until) {
      // The way between them at its narrowest.
      let W = Infinity;
      for (let i = 0; i < S.n && i * NPC.sample_m <= b.ahead + 0.5; i += 1) if (FOOT[S.kind[i]]) W = Math.min(W, S.L[i] + S.R[i]);
      // (A narrow stretch that is run one way at a time settles who goes: nobody gives way
      // one by one there unless two have met inside it.)
      const run = r.pas && o.pas && r.pas.P === o.pas.P, both = run && r.pas.P.inside.has(r.key) && r.pas.P.inside.has(o.key);
      if (W >= NPC.two_abreast_m || (r.pas && !both)) p = { mode: "right", until: now + 1 };
      else {
        const pr = this.pocket(r, b.ahead / 2), po = this.pocket(o, b.ahead / 2);
        const y = this.givesWay(r, pr, o, po);
        p = y ? { mode: "yield", yielder: y.key, spot: y === r ? pr : po, until: now + NPC.pair_s } : { mode: "stuck", until: now + NPC.pair_s };
        this.count(`negotiated:${p.mode}`);
      }
      this.pairs.set(key, p);
    } else p.until = Math.max(p.until, now + 1);
    if (p.mode === "right") return this.keepRight(r, L, R);
    if (p.mode === "yield") return p.yielder === r.key ? { yieldAt: p.spot } : {};
    return { stuck: true };
  }
  // ---- a passage only one can walk at a time (V3) ---------------------------------------------
  //: The narrow stretch ahead on ``r``'s way as the one thing it is for everyone who walks it,
  //: from either end: found once (its two mouths), then kept. null when there is none near.
  passageOf(r, S) {
    const a = r.host, map = this.map;
    if (r.pas) {
      const q = r.pas, P = q.P, out = q.dir > 0 ? P.b : P.a, back = q.dir > 0 ? P.a : P.b;
      // Through and out the far mouth, or the way changed and it is no longer on it: done with.
      // (Out: two and a half metres clear of the far mouth, so whoever is let in next from that
      // end does not meet them in it.)
      const past = (r.x - out[0]) * (out[0] - back[0]) + (r.z - out[1]) * (out[1] - back[1]) > 2.5 * Math.hypot(out[0] - back[0], out[1] - back[1]);
      const gone = S.narrow0 < 0 && !P.inside.has(r.key) && !r.act?.p.passage && Math.hypot(r.x - back[0], r.z - back[1]) > NPC.look_m + 6 + NPC.queue_gap_m * (P.wait[0].size + P.wait[1].size);
      if (!past && !gone) return q;
      P.inside.delete(r.key); P.wait[0].delete(r.key); P.wait[1].delete(r.key); r.pas = null;
      if (past) return null;
    }
    if (!a.ahead) return null;
    if (S.narrow0 < 0) {
      // Not in sight yet, but known (others have been through it) and on their way: the line
      // waiting at it may reach back further than they can see.
      for (const P of this.passages) {
        const waiting = P.wait[0].size + P.wait[1].size;
        if (!waiting) continue;
        for (const dir of [1, -1]) {
          const mouth = dir > 0 ? P.a : P.b, far = dir > 0 ? P.b : P.a, d = Math.hypot(r.x - mouth[0], r.z - mouth[1]);
          if (d > 10 + NPC.queue_gap_m * P.wait[dir > 0 ? 0 : 1].size || d < NPC.look_m - 1) continue;
          const at = a.ahead(d), beyond = a.ahead(d + Math.min(4, Math.hypot(far[0] - mouth[0], far[1] - mouth[1])));
          if (!at || !beyond || Math.hypot(at[0] - mouth[0], at[1] - mouth[1]) > 1.5) continue;
          // (Their way goes on into it, not past its mouth.)
          if ((beyond[0] - mouth[0]) * (far[0] - mouth[0]) + (beyond[1] - mouth[1]) * (far[1] - mouth[1]) <= 0) continue;
          r.pas = { P, dir };
          return r.pas;
        }
      }
      return null;
    }
    // Its near mouth, to a quarter of a metre; its far one, followed along the way.
    let m0 = S.narrow0;
    for (let q = m0 - 0.25; q > Math.max(0, m0 - NPC.sample_m); q -= 0.25) { const e = a.ahead(q), f = a.ahead(q + 0.3); if (!e || !f || this.widthOn(e, f) >= NPC.two_abreast_m) break; m0 = q; }
    let m1 = S.narrow1, wide = 0;
    for (let m = S.narrow0 + NPC.sample_m; m <= S.narrow0 + 150; m += NPC.sample_m) {
      const e = a.ahead(m), f = a.ahead(m + 0.3);
      if (!e || !f) break;
      const ek = map.kindAt(e[0], e[1]);
      if (!FOOT[ek] || ek === K.DOORWAY) break;
      if (this.widthOn(e, f) < NPC.two_abreast_m) { m1 = m; wide = 0; } else if ((wide += 1) >= 2) break;
    }
    const A = a.ahead(m0), B = a.ahead(m1 + 0.5) || a.ahead(m1);
    // (A pinch shorter than a pace and a half is stepped through, not taken in turns.)
    if (!A || !B || Math.hypot(B[0] - A[0], B[1] - A[1]) < 1.5) return null;
    let P = null, dir = 1;
    for (const c of this.passages) {
      if (Math.hypot(c.a[0] - A[0], c.a[1] - A[1]) < 1.6 && Math.hypot(c.b[0] - B[0], c.b[1] - B[1]) < 1.6) { P = c; dir = 1; break; }
      if (Math.hypot(c.a[0] - B[0], c.a[1] - B[1]) < 1.6 && Math.hypot(c.b[0] - A[0], c.b[1] - A[1]) < 1.6) { P = c; dir = -1; break; }
    }
    if (!P) { P = { a: A, b: B, dir: 0, since: this.now, inside: new Map(), wait: [new Map(), new Map()] }; this.passages.push(P); this.count("passages_found"); }
    r.pas = { P, dir };
    return r.pas;
  }
  //: The clear width across the way at a point (``e``, with ``f`` a step on along it).
  widthOn(e, f) {
    const d = Math.hypot(f[0] - e[0], f[1] - e[1]) || 1, hx = (f[0] - e[0]) / d, hz = (f[1] - e[1]) / d;
    return this.map.free(e[0], e[1], -hz, hx, NPC.lateral_m, FOOT) + this.map.free(e[0], e[1], hz, -hx, NPC.lateral_m, FOOT);
  }
  //: Whether ``r`` may go into the passage now. Let in already: yes. Else in the order they came
  //: to it, one every pace or so: when it is empty, whichever end has waited longest; when it is
  //: running their way, until it has run that way long enough with the other end waiting; when
  //: it is running the other way, no.
  mayEnter(r, q) {
    const P = q.P, now = this.now, mine = q.dir > 0 ? 0 : 1, theirs = 1 - mine;
    for (const [key, at] of P.inside) {
      const o = this.recs.get(key);
      // (Gone, on another way, or let in and never went in: no longer counted in it.)
      if (!o || o.pas?.P !== P || (!at.entered && now - at.t > 12)) P.inside.delete(key);
    }
    for (const w of P.wait) for (const [key, at] of w) { const o = this.recs.get(key); if (!o || o.pas?.P !== P || now - at.seen > 2) w.delete(key); }
    const held = P.inside.get(r.key);
    if (held) { if (!held.entered && r.scan.narrow0 === 0) held.entered = true; return true; }
    const first = (w) => { let t = Infinity, k = null; for (const [key, at] of w) if (at.since < t || (at.since === t && key < k)) { t = at.since; k = key; } return [t, k]; };
    const [theirT, theirK] = first(P.wait[theirs]), [myT, myK] = first(P.wait[mine]);
    const since = P.wait[mine].get(r.key)?.since ?? now;
    let ok;
    if (P.inside.size === 0) ok = !(theirT < since || (theirT === since && q.dir < 0 && theirK !== null));
    else if (P.dir === q.dir) ok = theirK === null || now - P.since < NPC.passage_green_s;
    else ok = false;
    // In turn: nobody at this end who has waited longer; and not on the heels of the last one in.
    if (ok && myK !== null && myK !== r.key && myT < since) ok = false;
    if (ok && now - (P.lastIn ?? -Infinity) < 0.6) ok = false;
    if (ok) {
      if (P.inside.size === 0 || P.dir !== q.dir) { P.dir = q.dir; P.since = now; }
      P.inside.set(r.key, { t: now, entered: r.scan.narrow0 === 0 }); P.wait[mine].delete(r.key); P.lastIn = now;
      return true;
    }
    const w = P.wait[mine].get(r.key);
    if (w) w.seen = now; else P.wait[mine].set(r.key, { since: now, seen: now });
    return false;
  }
  //: The way out of the passage ``r`` is at (from its mouth outward, on r's side), or null.
  laneOf(r) {
    const q = r.pas;
    if (!q) return null;
    const P = q.P, near = Math.hypot(r.x - P.a[0], r.z - P.a[1]) <= Math.hypot(r.x - P.b[0], r.z - P.b[1]);
    const mouth = near ? P.a : P.b, far = near ? P.b : P.a, L = Math.hypot(mouth[0] - far[0], mouth[1] - far[1]) || 1;
    return { x: mouth[0], z: mouth[1], hx: (mouth[0] - far[0]) / L, hz: (mouth[1] - far[1]) / L, len: 6.5 };
  }
  //: Their place in the line at a passage's mouth: ``k`` back from it, a pace apart, along the
  //: side of the way out of it that has the room (so those coming out walk straight on by).
  passageSlot(q, k, r) {
    const P = q.P, mine = q.dir > 0 ? 0 : 1;
    const mouth = q.dir > 0 ? P.a : P.b, far = q.dir > 0 ? P.b : P.a, L = Math.hypot(mouth[0] - far[0], mouth[1] - far[1]) || 1;
    const ux = (mouth[0] - far[0]) / L, uz = (mouth[1] - far[1]) / L;
    let line = (P.line ||= [null, null])[mine];
    if (!line) {
      // Which side of the way out has room for a line, a body's width clear of that way.
      const px = mouth[0] + ux * 2.5, pz = mouth[1] + uz * 2.5;
      const right = this.map.free(px, pz, -uz, ux, NPC.lateral_m, STAND), left = this.map.free(px, pz, uz, -ux, NPC.lateral_m, STAND);
      const room = Math.max(right, left), off = Math.min(1.15, room - r.r - 0.05);
      line = P.line[mine] = off >= 0.85 ? { vx: right >= left ? -uz : uz, vz: right >= left ? ux : -ux, off, start: 1.2 } : { vx: 0, vz: 0, off: 0, start: 6.5 };
    }
    const m = line.start + NPC.queue_gap_m * k, x = mouth[0] + ux * m + line.vx * line.off, z = mouth[1] + uz * m + line.vz * line.off;
    return STAND[this.map.kindAt(x, z)] ? { x, z } : null;
  }
  //: Where ``r`` stands in the order of those waiting at its end (0: next in).
  passageRank(r, q) {
    const w = q.P.wait[q.dir > 0 ? 0 : 1], me = w.get(r.key);
    if (!me) return w.size;
    let k = 0;
    for (const [key, at] of w) if (at.since < me.since || (at.since === me.since && key < r.key)) k += 1;
    return k;
  }
  //: On the walk: a narrow passage at hand. Coming up to its mouth and not their turn: into the
  //: line beside the mouth. True when the command is taken.
  passage(r, S) {
    const q = this.passageOf(r, S);
    if (!q) return false;
    const P = q.P;
    if (P.inside.has(r.key)) { this.mayEnter(r, q); return false; }
    const mouth = q.dir > 0 ? P.a : P.b, mine = q.dir > 0 ? 0 : 1;
    // (Not at it yet -- the mouth, or the end of the line waiting at it: on.)
    if (Math.hypot(r.x - mouth[0], r.z - mouth[1]) > 5 + NPC.queue_gap_m * P.wait[mine].size) return false;
    if (this.mayEnter(r, q)) return false;
    const c = r.cmd, spot = this.passageSlot(q, this.passageRank(r, q), r) || (STAND[r.kind] ? { x: r.x, z: r.z } : null);
    if (!spot) { c.pace = 0; c.why = "letting them through"; return true; }
    const res = this.propose(r, { kind: "wait", spot, must: true, forced: true, why: "letting them through", passage: true, slot: true });
    if (!res.ok) { c.pace = 0; c.why = "letting them through"; return true; }
    c.goto = Math.hypot(spot.x - r.x, spot.z - r.z) > 0.25 ? this.toward(r, spot, -1) : null; c.hold = !c.goto; c.state = "wait"; c.why = "letting them through";
    return true;
  }
  //: Waiting at a passage's mouth: looked at again -- in when it is their turn; up the line as
  //: those in front go in.
  passageAgain(r, S) {
    const q = r.pas;
    if (!q) { this.end(r, "complete", "no_passage"); return; }
    if (this.mayEnter(r, q)) { this.end(r, "complete", "their_turn"); this.count("passage_turns"); return; }
    const act = r.act, spot = this.passageSlot(q, this.passageRank(r, q), r);
    if (spot && (Math.abs(spot.x - act.spot.x) > 0.05 || Math.abs(spot.z - act.spot.z) > 0.05) && !this.reservedBy(spot.x, spot.z, r.key)) {
      this.release(act.spot.x, act.spot.z, r); act.spot = spot; act.arrived = false; this.reserve(spot.x, spot.z, r);
      r.cmd.goto = this.toward(r, spot, 1); r.cmd.hold = false;
    }
  }
  //: The way halved: each takes the half on their own right.
  keepRight(r, L, R) {
    const W = L + R, mine = (R - L) / 2 + W / 4;
    return { side: clamp(mine, -Math.max(0, L - r.r - 0.05), Math.max(0, R - r.r - 0.05)) };
  }
  //: Where ``r`` could stand aside along its own way so someone can pass: here, a little on
  //: (no further than ``fwd``), or back the way it came; {x, z, cost} or null.
  pocket(r, fwd = 3) {
    const a = r.host;
    if (!a.ahead) return null;
    for (let k = 0; k <= 60; k += 1) {
      const m = k === 0 ? 0 : k % 2 ? -Math.ceil(k / 2) : k / 2;
      if (m > fwd || m < -30) continue;
      const p = a.ahead(m), q = a.ahead(m + 0.5);
      if (!p || !q) continue;
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < 1e-6 || !STAND[this.map.kindAt(p[0], p[1])]) continue;
      const hx = (q[0] - p[0]) / d, hz = (q[1] - p[1]) / d;
      const R = this.map.free(p[0], p[1], -hz, hx, NPC.lateral_m, STAND), L = this.map.free(p[0], p[1], hz, -hx, NPC.lateral_m, STAND);
      if (L + R < NPC.two_abreast_m) continue;
      // At the edge: the wall's side rather than the kerb's.
      const roadRight = ROADLIKE[this.map.kindAt(p[0] - hz * (R + 0.3), p[1] + hx * (R + 0.3))] === 1;
      const roadLeft = ROADLIKE[this.map.kindAt(p[0] + hz * (L + 0.3), p[1] - hx * (L + 0.3))] === 1;
      const right = roadRight === roadLeft ? R >= L : !roadRight;
      const off = right ? R - r.r - 0.05 : -(L - r.r - 0.05);
      const x = p[0] - hz * off, z = p[1] + hx * off;
      if (this.reservedBy(x, z, r.key) || this.near(x, z, 0.5, (q2) => q2 !== r && q2.speed < 0.15)) continue;
      return { x, z, m, cost: Math.abs(m) * (m < 0 ? 1.2 : 1) };
    }
    return null;
  }
  //: Which of two gives way (or null: neither can). The one who can stand aside; then the one
  //: who has waited less; then the one for whom it is nearer; then the less pressed; then by name.
  givesWay(a, pa, b, pb) {
    if (!pa && !pb) return null;
    if (!pa) return b;
    if (!pb) return a;
    const wa = Math.floor(a.waited / NPC.wait_class_s), wb = Math.floor(b.waited / NPC.wait_class_s);
    if (wa !== wb) return wa < wb ? a : b;
    if (Math.abs(pa.cost - pb.cost) > 1) return pa.cost < pb.cost ? a : b;
    const ua = Math.round(this.urgencyOf(a) * 4), ub = Math.round(this.urgencyOf(b) * 4);
    if (ua !== ub) return ua < ub ? a : b;
    return a.key > b.key ? a : b;
  }
  //: Walking with their own: the side that keeps them abreast where the way is wide enough, in
  //: file where it is not; and their pace brought to the one in front's.
  formation(r, side, L, R) {
    const g = r.host.group;
    let lead = r, rank = 0;
    this.near(r.x, r.z, 6, (o) => {
      if (o === r || o.host.group !== g || o.act) return;
      if (o.key < lead.key) lead = o;
      if (o.key < r.key) rank += 1;
    });
    if (lead === r) return side;
    const S = r.scan, dx = lead.x - r.x, dz = lead.z - r.z, ahead = dx * S.hx + dz * S.hz;
    const abreast = Math.floor((L + R - 0.3) / 0.7) >= 2 && !this.pairsNear(r);
    // Two abreast and the rest behind in twos; in file, a pace apart.
    const row = abreast ? Math.floor(rank / 2) : rank, col = abreast ? rank % 2 : 0;
    const wantBack = row * 0.95, off = abreast && col === 1 ? -0.7 : 0;
    const err = ahead - wantBack;
    r.cmd.pace *= clamp(1 + err * 0.35, 0.55, 1.25);
    r.cmd.why = abreast ? "walking together" : "in file";
    return clamp(lead.cmd.side + off, -(L - r.r - 0.05), Math.max(0, R - r.r - 0.05));
  }
  pairsNear(r) {
    // Someone coming the other way close by: fall into file to let them through.
    let coming = false;
    const S = r.scan;
    this.near(r.x + S.hx * 3, r.z + S.hz * 3, 4, (o) => { if (o !== r && o.speed > 0.2 && o.scan.hx * S.hx + o.scan.hz * S.hz < -0.4) { coming = true; return true; } });
    return coming;
  }

  // ---- crossing a roadway ----------------------------------------------------------------------
  //: A vehicle coming that will reach about ``r`` within a few seconds.
  trafficNear(r, reach) {
    for (const v of this.vehicles) {
      if (!(v.speed > 0.5) || v.yielding) continue;
      const dx = r.x - v.x, dz = r.z - v.z;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), along = dx * fx + dz * fz, across = Math.abs(dx * fz - dz * fx);
      if (along > 0 && across < (v.wid || 1.9) / 2 + 1.5 && along / v.speed < 4) return v;
    }
    return null;
  }
  //: The roadway ahead on ``r``'s way: null (none near), {go: true, side?} or {go: false, why,
  //: persistent?}.
  gate(r, S) {
    if (S.cross0 < 0 || S.cross0 > NPC.kerb_look_m) return null;
    const a = r.host;
    if (!S.crossLegal) return { go: false, why: "no_lawful_crossing", persistent: true };
    if (S.crossShut) return { go: false, why: "crossing_shut", persistent: true };
    if (a.signalHold) return { go: false, why: "signal" };
    const len = S.cross1 - S.cross0;
    // (To one side of the way over: right of the way the crossing itself runs, not of the pavement before it.)
    const c0 = a.ahead(S.cross0 + 0.3) || [r.x, r.z], c1 = a.ahead(Math.max(S.cross0 + 0.6, S.cross1 - 0.3)) || c0, cl = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]);
    const rx = cl > 1e-6 ? -(c1[1] - c0[1]) / cl : -S.hz, rz = cl > 1e-6 ? (c1[0] - c0[0]) / cl : S.hx;
    // The line walked over, and the first step and a half up on the far side: is it clear of
    // anything standing (a car across the crossing, one parked on the ramp, people filling the
    // far corner)? If not, a line a little to one side of it, still on the crossing.
    const clear = (off) => {
      for (let m = S.cross0 + 0.25; m <= S.cross1 + 1.5; m += 0.5) {
        const p = a.ahead(m);
        if (!p) return m > S.cross1;
        const x = p[0] + rx * off, z = p[1] + rz * off, k = this.map.kindAt(x, z);
        if (m < S.cross1 - 0.3 ? !(k === K.CROSSWALK || (a.mayCrossRoad && ROADLIKE[k])) : !(FOOT[k] || k === K.CROSSWALK || (a.mayCrossRoad && ROADLIKE[k]))) return false;
        const v = this.vehicleOver(x, z, r.r + 0.1, (q) => !(q.speed > 0.5));
        if (v) { this.blockingVehicle = v; return false; }
        if (m > S.cross1 - 0.3 && this.near(x, z, r.r + NPC.body_m + 0.08, (o) => o !== r && o.speed < 0.15 && !ROADLIKE[o.kind])) { this.blockingVehicle = null; return false; }
        // (Nor anyone held up on the crossing itself along it: not in behind them.)
        if (m <= S.cross1 - 0.3 && this.near(x, z, r.r + NPC.body_m, (o) => o !== r && o.speed < 0.15 && ROADLIKE[o.kind])) { this.blockingVehicle = null; return false; }
      }
      return true;
    };
    this.blockingVehicle = undefined;
    let side;
    const tries = r.crossSide ? [r.crossSide, 0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1] : [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1];
    for (const off of tries) if (clear(off)) { side = off; break; }
    if (side === undefined) {
      const v = this.blockingVehicle;
      if (v) return { go: false, why: "vehicle_on_crossing", persistent: (v.stillFor || 0) > NPC.persistent_s, x: v.x, z: v.z };
      return { go: false, why: this.blockingVehicle === null ? "far_kerb_full" : "crossing_shut", persistent: this.blockingVehicle !== null };
    }
    // The traffic: nothing that will be at the crossing before they are over it, and a little.
    const need = (len + 1) / Math.max(0.6, r.pace) + NPC.gap_s;
    const mid = a.ahead((S.cross0 + S.cross1) / 2) || [r.x, r.z];
    // (Where the host has its own lights and gaps -- ``trafficByHost`` -- that is its to say.)
    if (!a.trafficByHost) for (const v of this.vehicles) {
      if (!(v.speed > 0.5) || v.yielding) continue;
      const dx = mid[0] - v.x, dz = mid[1] - v.z;
      if (Math.abs(dx) > 90 || Math.abs(dz) > 90) continue;
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), along = dx * fx + dz * fz, across = Math.abs(dx * fz - dz * fx);
      if (along > -(v.len || 4.5) && across < len / 2 + (v.wid || 1.9) / 2 + 0.5 && along / v.speed < need) return { go: false, why: "traffic" };
    }
    return { go: true, side };
  }
  //: Held at the kerb by the gate: a place to wait there that is one (not the ramp, not in
  //: anyone's way), found and kept; what they wait for is looked at again each time.
  waitFor(r, S, gate) {
    const a = r.host, c = r.cmd;
    // Shut for good (no lawful crossing, a wall across it, a car that is not going to move):
    // not a wait but another way.
    if (gate.persistent && this.stuck(r, "static", gate.x ?? S.x[Math.min(S.n - 1, Math.ceil(S.cross0) + 1)], gate.z ?? S.z[Math.min(S.n - 1, Math.ceil(S.cross0) + 1)], gate.why)) return;
    const back = a.ahead(Math.max(0, S.cross0 - NPC.kerb_back_m)) || [r.x, r.z];
    let spot = STAND[this.map.kindAt(r.x, r.z)] && S.cross0 <= NPC.kerb_back_m + 0.6 && !this.landing(r.x, r.z) && this.validate(r, "wait", r.x, r.z, { forced: true }).ok && !this.near(r.x, r.z, 0.5, (o) => o !== r && o.speed < 0.15) ? { x: r.x, z: r.z } : null;
    void back;
    // Else in file back along the way they came, clear of where those coming over step up.
    spot ||= this.fileSpot(r, Math.max(0, S.cross0 - NPC.kerb_back_m)) || this.findSpot(r, "wait", r.x, r.z, NPC.spot_reach_m);
    if (!spot) {
      // Nowhere to wait at this kerb that is not in the way: stop short of it, where they are,
      // if that is a place; else go on looking (the recovery loop will find another way).
      if (STAND[r.kind]) spot = { x: r.x, z: r.z }; else { c.pace = 0; c.why = gate.why; return; }
    }
    const res = this.propose(r, { kind: "wait", spot, must: true, forced: true, why: gate.why, gate: true, m: spot.m === undefined ? 0 : -1, file: spot.k });
    if (res.ok) { c.goto = Math.hypot(spot.x - r.x, spot.z - r.z) > 0.25 ? this.toward(r, spot, -1) : null; c.hold = !c.goto; c.state = "wait"; c.why = gate.why; r.waitSince ??= this.now; }
    else { c.pace = 0; c.why = gate.why; }
  }
  //: Waiting at a kerb: looked at again -- over when the gate says go.
  gateAgain(r, S) {
    const g = this.gate(r, S);
    if (!g || g.go) { if (g?.side !== undefined) r.crossSide = g.side; this.end(r, "complete", "clear"); r.waitSince = undefined; return; }
    r.act.p.why = g.why; r.cmd.why = g.why;
    // Still waiting: up the file as those in front go.
    if (r.act.p.file > 0 && r.act.arrived && this.now - (r.act.movedUp ?? r.act.t0) > 1.5) {
      r.act.movedUp = this.now;
      const up = this.fileSpot(r, Math.max(0, S.cross0 - NPC.kerb_back_m));
      if (up && Math.hypot(up.x - r.x, up.z - r.z) > 0.6 && Math.hypot(up.x - r.x, up.z - r.z) < 4 && S.cross0 >= 0) { this.release(r.act.spot.x, r.act.spot.z, r); r.act.spot = up; r.act.arrived = false; r.act.p.file = up.k; this.reserve(up.x, up.z, r); }
    }
    const waited = this.now - (r.waitSince ?? r.act.t0);
    // (Traffic and lights pass. A car across the crossing, a full far kerb: only so long.)
    if (g.persistent || (g.why !== "traffic" && g.why !== "signal" && waited > NPC.persistent_s * r.trait.patience)) this.stuck(r, "static", g.x ?? S.x[Math.min(S.n - 1, Math.ceil(Math.max(0, S.cross0)) + 1)], g.z ?? S.z[Math.min(S.n - 1, Math.ceil(Math.max(0, S.cross0)) + 1)], g.why);
  }

  // ---- arriving: the door, the queue -----------------------------------------------------------
  //: Near the place they are going: whether it is open and has room; if not, the queue (while
  //: there is room for one beside the door), somewhere else that would do, or another time.
  //: True when it has taken the command.
  arriving(r, S) {
    const a = r.host, dest = a.dest;
    if (!dest || !(a.remaining < 9) || !dest.door) return false;
    const occ = this.occupancyOf(dest);
    if (occ && occ.open === false) { this.count("destination_shut"); return this.elsewhere(r, "shut"); }
    if (r.admitted === dest.id) return this.door(r, dest);
    const q = this.queues.get(dest.id);
    if (this.doorFree(r, dest, occ) && !(q && q.list.length)) { this.admit(r, dest); return this.door(r, dest); }
    // Full, or someone in the doorway: the line beside the door, while there is room in it.
    const list = (q ? q.list : []), k = list.indexOf(r.key) >= 0 ? list.indexOf(r.key) : list.length;
    if (k < NPC.queue_most) {
      const spot = this.queueSpot(dest, k, r);
      if (spot) {
        const res = this.propose(r, { kind: "queue", spot, dest: dest.id, must: true, forced: true, why: "queueing", ahead: k, slot: true });
        if (res.ok) { this.joinQueue(r, dest); r.cmd.goto = this.toward(r, spot, 1); r.cmd.state = "queue"; r.cmd.why = "queueing"; return true; }
      }
    }
    this.count("queue_full");
    return this.elsewhere(r, "full");
  }
  //: Whether someone may go in at a place's door now: room inside (where that is known), nobody
  //: else in the doorway or on their way through it, nobody coming out.
  doorFree(r, dest, occ) {
    if (occ && this.roomIn(dest, occ) <= 0) return false;
    const t = this.doors.get(dest.id), d = dest.door;
    if (t && t.owner !== r.key && this.now < t.until && this.recs.has(t.owner)) return false;
    return !this.near(d.x, d.z, 2, (o) => o !== r && o.host.leaving && o.kind === K.DOORWAY);
  }
  //: Let in: the doorway theirs while they go through it (a few seconds, kept while they come).
  door(r, dest) {
    let t = this.doors.get(dest.id);
    if (!t) this.doors.set(dest.id, t = { owner: null, until: 0 });
    if (t.owner === r.key || this.now >= t.until || !this.recs.has(t.owner)) { t.owner = r.key; t.until = this.now + NPC.door_token_s; }
    // Their turn at the door and held up by people stood about it: those are asked to make way,
    // and meanwhile past them close.
    if (t.owner === r.key && r.still > 0.6) {
      r.squeezeUntil = this.now + 3;
      this.near(r.x, r.z, 1.3, (o) => { if (o !== r && o.act) this.askAside(r, o); });
    }
    return false;
  }
  joinQueue(r, dest) {
    let q = this.queues.get(dest.id);
    if (!q) this.queues.set(dest.id, q = { list: [], dest });
    if (!q.list.includes(r.key)) q.list.push(r.key);
    r.queueOf = dest.id;
  }
  leaveQueue(r) {
    const q = this.queues.get(r.queueOf);
    if (q) { const i = q.list.indexOf(r.key); if (i >= 0) q.list.splice(i, 1); if (!q.list.length) this.queues.delete(r.queueOf); }
    r.queueOf = null;
  }
  //: The k-th place in a queue: beside the door along the wall (``dest.queueDir``, or whichever
  //: way along the wall there is room), a pace apart, never in the doorway, the way left open.
  queueSpot(dest, k, r) {
    let line = dest._line;
    if (line === undefined) {
      // The step outside the door (the first ground to stand on, straight out from it), and
      // which way along the wall from there has room for a line.
      line = null;
      const d = dest.door, axes = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [ox, oz] of axes) {
        let t = null;
        for (let m = 0; m <= 2.5 && !t; m += 0.25) { const k0 = this.map.kindAt(d.x + ox * m, d.z + oz * m); if (STAND[k0]) t = [d.x + ox * (m + 0.3), d.z + oz * (m + 0.3)]; else if (k0 !== K.DOORWAY) break; }
        if (!t) continue;
        const sides = dest.queueDir ? [dest.queueDir] : [[-oz, ox], [oz, -ox]];
        for (const [dx, dz] of sides) {
          let ok = true;
          for (let m = 1; m <= 2.5 && ok; m += 0.5) ok = STAND[this.map.kindAt(t[0] + dx * m, t[1] + dz * m)] === 1;
          if (ok) { line = { x: t[0], z: t[1], dx, dz }; break; }
        }
        if (line) break;
      }
      dest._line = line;
    }
    if (!line) return null;
    const m = 1.1 + NPC.queue_gap_m * k, x = line.x + line.dx * m, z = line.z + line.dz * m;
    if (!STAND[this.map.kindAt(x, z)]) return null;
    return this.validate(r, "queue", x, z, { forced: true }).ok ? { x, z } : null;
  }
  //: In a queue: move up as those in front go in; at the front, in when there is room.
  queueStep(r) {
    const act = r.act, q = this.queues.get(act.p.dest), dest = q?.dest;
    if (!q || !dest) return;
    const k = q.list.indexOf(r.key), spot = this.queueSpot(dest, k, r);
    if (spot && (spot.x !== act.spot.x || spot.z !== act.spot.z) && !this.reservedBy(spot.x, spot.z, r.key)) { this.release(act.spot.x, act.spot.z, r); act.spot = spot; act.arrived = false; this.reserve(spot.x, spot.z, r); r.cmd.goto = spot; r.cmd.hold = false; }
    const occ = this.occupancyOf(dest);
    if (occ && occ.open === false) { this.end(r, "abort", "shut"); this.elsewhere(r, "shut"); return; }
    if (k === 0 && this.doorFree(r, dest, occ)) { this.admit(r, dest); this.door(r, dest); this.end(r, "complete", "room_inside"); return; }
    // Waited long enough for what it is: somewhere else, if there is anywhere.
    if (this.now - act.t0 > 90 * r.trait.patience && this.host.alternatives) { this.end(r, "abort", "queue_too_slow"); this.elsewhere(r, "queue_too_slow"); }
  }
  //: Somewhere else that would do (the host's list, best first; none tried twice), or, with
  //: nowhere, a safe place to wait and another try later. True when the command is taken.
  elsewhere(r, why) {
    const a = r.host, H = this.host;
    if (H.alternatives && H.setDestination) {
      for (const alt of H.alternatives(a) || []) {
        const id = keyOf(alt.id);
        if (r.tried.has(id) || (a.dest && keyOf(a.dest.id) === id)) continue;
        r.tried.set(id, this.now);
        const occ = this.occupancyOf(alt);
        if (occ && (occ.open === false || occ.inside >= occ.capacity)) continue;
        this.lifeCount("substitute", "propose");
        if (a.dest) r.tried.set(keyOf(a.dest.id), this.now);
        if (H.setDestination(a, alt)) { this.lifeCount("substitute", "execute"); this.count(`substituted:${why}`); r.stall = null; return true; }
      }
    }
    return this.safeWait(r, why);
  }
  //: A place in file: back along their own way from ``headM`` metres on (a kerb, a mouth, where
  //: they stand), a pace apart, to the side of the way where there is room for that, the first
  //: that is ground to stand on, clear of where people come out, not taken and not stood in.
  //: {x, z, m, k} or null. Whoever comes first stands nearest; the rest behind, in the order
  //: they came -- a line, wherever a line has to form, without anyone being told its shape.
  fileSpot(r, headM = 0, lane = null) {
    const a = r.host;
    if (!a.ahead) return null;
    for (let k = 0; k < 40; k += 1) {
      const m = headM - NPC.queue_gap_m * k, p = a.ahead(m), q = a.ahead(m + 0.4);
      if (!p) { if (m < 0) break; continue; }
      const d = q ? Math.hypot(q[0] - p[0], q[1] - p[1]) : 0;
      const hx = d > 1e-6 ? (q[0] - p[0]) / d : r.scan.hx, hz = d > 1e-6 ? (q[1] - p[1]) / d : r.scan.hz;
      if (!STAND[this.map.kindAt(p[0], p[1])]) continue;
      // To the side with the room (the wall's rather than the kerb's), a body clear of the way itself.
      const R = this.map.free(p[0], p[1], -hz, hx, NPC.lateral_m, STAND), L = this.map.free(p[0], p[1], hz, -hx, NPC.lateral_m, STAND);
      const roadRight = ROADLIKE[this.map.kindAt(p[0] - hz * (R + 0.3), p[1] + hx * (R + 0.3))] === 1, roadLeft = ROADLIKE[this.map.kindAt(p[0] + hz * (L + 0.3), p[1] - hx * (L + 0.3))] === 1;
      const right = roadRight === roadLeft ? R >= L : !roadRight, room = right ? R : L;
      const off = Math.min(1.0, room - r.r - 0.05) * (right ? 1 : -1);
      const x = Math.abs(off) >= 0.5 ? p[0] - hz * off : p[0], z = Math.abs(off) >= 0.5 ? p[1] + hx * off : p[1];
      if (!STAND[this.map.kindAt(x, z)] || this.landing(x, z) || (lane && inWay(lane, x, z))) continue;
      if (this.reservedBy(x, z, r.key) || this.near(x, z, 0.5, (o) => o !== r && (o.speed < 0.15 || o.cmd.hold))) continue;
      return { x, z, m, k };
    }
    return null;
  }
  //: Stood where people come out (a door's front, a crossing's landing, a passage's mouth) with
  //: nowhere beside to go: back along their own way to the first ground clear of it.
  backOff(r, bad) {
    if (!bad || !r.host.ahead) return null;
    for (let m = -1.5; m >= -8; m -= 0.5) {
      const p = r.host.ahead(m);
      if (!p) break;
      if (STAND[this.map.kindAt(p[0], p[1])] && !this.landing(p[0], p[1]) && !this.reservedBy(p[0], p[1], r.key)) return { x: p[0], z: p[1], m };
    }
    return null;
  }
  //: Nothing to be done but wait somewhere safe and try again later; after long enough, give up
  //: (``cmd.abort``: the host sends them home, or leaves them standing where it is safe).
  safeWait(r, why) {
    const c = r.cmd, since = r.stall?.since ?? this.now;
    // (Not in the way out of a passage, nor where a crossing lands: somewhere beside.)
    const lane = this.laneOf(r), bad = (lane && inWay(lane, r.x, r.z)) || this.landing(r.x, r.z);
    // (Nor where only one can walk: back out to where two can pass.)
    const tight = !bad && r.scan.n > 0 && FOOT[r.scan.kind[0]] && r.scan.L[0] + r.scan.R[0] < NPC.two_abreast_m ? this.pocket(r, 0) : null;
    // (Turned away at a door -- full, shut: well back from it and its line, not stood at it.)
    const away = NOT_THE_WAY.has(why) && r.host.dest?.door && Math.hypot(r.x - r.host.dest.door.x, r.z - r.host.dest.door.z) < 7 ? r.host.ahead?.(-7) || r.host.ahead?.(-4) : null;
    const far = away ? this.findSpot(r, "wait", away[0], away[1], NPC.spot_reach_m, null, lane) : null;
    const spot = far ? far : tight ? tight : !bad && STAND[r.kind] && this.validate(r, "wait", r.x, r.z, { forced: true }).ok ? { x: r.x, z: r.z } : this.findSpot(r, "wait", r.x, r.z, NPC.spot_reach_m, null, lane) || (bad && this.landing(r.x, r.z) !== 2 ? this.fileSpot(r, -1.2, lane) : null) || this.backOff(r, bad) || (STAND[r.kind] ? { x: r.x, z: r.z } : null);
    if (!spot) { this.count("no_safe_place"); c.pace = NOSTOP[r.kind] ? 1 : 0; c.why = "no safe place"; c.abort = this.now - since > NPC.giveup_s; return false; }
    const giveUp = this.now - since > NPC.giveup_s * r.trait.patience;
    const res = this.propose(r, { kind: giveUp ? "abort" : "wait", spot, must: true, forced: true, why: giveUp ? "given up" : "blocked", cause: why, way: !NOT_THE_WAY.has(why), m: spot.m || 0 });
    if (!res.ok) return false;
    r.retryAt = this.now + NPC.retry_s[Math.min(r.retries, NPC.retry_s.length - 1)]; r.retries += 1;
    if (far) r.act.p.m = -1;
    c.goto = Math.hypot(spot.x - r.x, spot.z - r.z) > 0.25 ? this.toward(r, spot, far ? -1 : spot.m || 0) : null; c.hold = !c.goto; c.state = r.act.kind; c.why = giveUp ? "given up" : "waiting for the way to clear"; c.abort = giveUp;
    if (giveUp) this.count(`gave_up:${why}`);
    return true;
  }

  // ---- the recovery loop (C) -------------------------------------------------------------------
  //: Not getting anywhere while meaning to. What is in the way; whether it will pass; then: wait
  //: (it will), or another way round, or another place, or somewhere safe and another try.
  recover(r, S, inRoad) {
    const c = r.cmd;
    const means = !c.hold && !r.act;
    // (Standing because they chose to -- a wait, a word, giving way -- is not being stuck: the
    // time counts from when they last meant to walk.)
    // (Stood by the host for its own reasons -- its lights, a look at something, a word: its business.)
    if (!means || r.host.hostStill) r.meantSince = this.now;
    if (!means || r.still < NPC.stall_s || this.now - (r.meantSince ?? -Infinity) < NPC.stall_s) { if (r.still === 0 && r.stall && this.now - r.stall.seen > 3) { r.stall = null; r.retries = 0; } return; }
    // What is in the way.
    let type = "unknown", bx = r.x + S.hx, bz = r.z + S.hz;
    const v = this.vehicleOver(r.x + S.hx * 0.8, r.z + S.hz * 0.8, r.r + 0.2);
    if (v) { type = (v.stillFor || 0) > NPC.persistent_s ? "static" : "vehicle"; bx = v.x; bz = v.z; }
    else if (!r.host.wayTrusted && S.blockAt >= 0 && S.blockAt <= 2) { type = "static"; bx = S.x[Math.min(S.n - 1, Math.round(S.blockAt))]; bz = S.z[Math.min(S.n - 1, Math.round(S.blockAt))]; }
    else {
      let who = null;
      this.near(r.x + S.hx * 0.8, r.z + S.hz * 0.8, 1.3, (o) => { if (o !== r && (!who || o.key < who.key)) who = o; });
      if (who) { type = "agents"; bx = who.x; bz = who.z; }
      // Behind someone who is themselves trying to get on (a file shuffling into a doorway, a
      // crowd at a passage's mouth): a queue, not a block. Followed, for as long as a queue is.
      if (who && !who.act && !who.cmd.hold && r.still < NPC.persistent_s * r.trait.patience) { c.why = "in a queue"; c.state = "queued"; return; }
    }
    if (inRoad) { c.pace = 1; return; }            // (in a roadway: nothing to decide but to get out of it)
    // At a passage's mouth, in its line or going in: a queue, kept in order by the passage itself.
    if (r.pas && type !== "static" && r.still < NPC.persistent_s * 2 * r.trait.patience) { c.why = "in a queue"; c.state = "queued"; return; }
    this.stuck(r, type, bx, bz);
  }
  //: In a roadway with the way on shut: another way from where they are (which turns them
  //: round), or straight back to the nearest ground that is not roadway. True when taken.
  escape(r, S) {
    const now = this.now;
    this.count("escape_roadway");
    if (this.host.reroute && now - r.lastReroute >= 3) {
      r.lastReroute = now;
      const got = this.host.reroute(r.host, { x: r.x + S.hx * 1.5, z: r.z + S.hz * 1.5, hard: true, why: "shut_in_crossing" });
      this.count(`reroute:${got}`);
      if (got === "changed") { r.stall = null; return false; }
    }
    // Back the way they came, to the first ground that is one to stand on.
    const a = r.host;
    if (a.ahead) for (let m = -0.5; m >= -20; m -= 0.5) {
      const p = a.ahead(m);
      if (!p) break;
      if (!STAND[this.map.kindAt(p[0], p[1])]) continue;
      const back = a.ahead(m - 0.8) || p;
      r.cmd.goto = { x: back[0], z: back[1] }; r.cmd.why = "back to the kerb"; r.cmd.state = "retreat";
      r.retreat = { x: back[0], z: back[1], until: this.now + 12 };
      return true;
    }
    return false;
  }
  //: ``r`` cannot go on because of something at (x, z): ``type`` "static" (it will not move),
  //: "agents", "vehicle" or "unknown". True when the command has been taken (waiting somewhere,
  //: or given up); false when they have another way or place and go on.
  stuck(r, type, x, z, cause = type) {
    const now = this.now;
    if (!r.stall || r.stall.type !== type) { r.stall = { type, since: now - Math.min(r.still, 5), seen: now, cause }; this.count(`stalled:${type}`); }
    r.stall.seen = now;
    const age = now - r.stall.since;
    const persistent = type === "static" || age > NPC.persistent_s * r.trait.patience;
    if (!persistent) {
      // It will pass: wait where they are if that is a place to wait, else somewhere that is.
      return this.safeWait(r, cause);
    }
    // It will not: another way, when one has not just been asked for.
    const thing = this.cellKey(x, z, 2);
    r.asked ||= new Set();
    if (this.host.reroute && now - r.lastReroute >= NPC.reroute_min_s && !r.asked.has(thing) && (r.ways || 0) < NPC.ways_most) {
      r.lastReroute = now; r.asked.add(thing);
      const got = this.host.reroute(r.host, { x, z, hard: true, why: cause });
      if (got === "changed") r.ways = (r.ways || 0) + 1;
      this.count(`reroute:${got}`);
      if (got === "changed") { if (r.act) this.end(r, "replan", "another_way"); r.stall = null; r.retries = 0; r.waitSince = undefined; return false; }
      // No other way: another place.
      return this.elsewhere(r, cause);
    }
    return this.safeWait(r, cause);
  }
  //: Waiting because the way was blocked: looked at again -- on when it has cleared, another
  //: try at a way round when the time for one has come.
  blockedAgain(r, S) {
    const act = r.act;
    if (this.now < act.minUntil) return;
    // Is the way still blocked from here? (What stood in it gone, or a way round it now.)
    const B = this.bodies(r, S), [L, R] = this.room(r, 3);
    const blockedByBody = B.stat && this.passSide(r, B.stat, L, R, false) === null;
    const g = S.cross0 >= 0 && S.cross0 <= NPC.kerb_look_m + 4 ? this.gate(r, S) : null;
    const blockedStatic = !r.host.wayTrusted && S.blockAt >= 0 && S.blockAt <= 6 && (S.cross0 < 0 || S.blockAt < S.cross0);
    const v = this.vehicleOver(r.x + S.hx * 1.2, r.z + S.hz * 1.2, r.r + 0.2);
    if (!blockedByBody && !blockedStatic && !v && (!g || g.go)) {
      this.end(r, "complete", "way_clear"); this.count("recovered"); r.stall = null; r.retries = 0; r.waitSince = undefined;
      return;
    }
    if (this.now >= r.retryAt) {
      const stall = r.stall || { type: "unknown", cause: "blocked" };
      this.end(r, "replan", "retry");
      this.stuck(r, blockedStatic || (g && g.persistent) ? "static" : stall.type, r.x + S.hx * 2, r.z + S.hz * 2, stall.cause);
    }
  }

  // ---- thinking: every two to five seconds -----------------------------------------------------
  review(r) {
    const a = r.host, S = r.scan, now = this.now;
    if (r.act?.kind === "abort") {
      // Given up, but things change: another look for a way now and then.
      if (now >= r.retryAt && this.host.reroute) {
        r.retryAt = now + 30;
        if (this.host.reroute(a, { x: r.x + S.hx * 2, z: r.z + S.hz * 2, hard: true, why: "retry" }) === "changed") { this.end(r, "replan", "a_way_again"); this.count("recovered_after_giving_up"); r.stall = null; }
      }
      return;
    }
    if (r.act && now < r.act.minUntil) return;
    // A jam ahead, known before it is reached: another way, if there is one worth it.
    if (!r.act && a.ahead && this.host.reroute && now - r.lastReroute >= NPC.reroute_min_s * 2 && !r.jamAsked && (r.ways || 0) < NPC.ways_most) {
      for (const m of NPC.jam_look_m) {
        const p = a.ahead(m);
        if (!p) break;
        const jam = this.jamAt(p[0], p[1]);
        if (!jam) continue;
        r.lastReroute = now; r.jamAsked = true;                     // (once a trip: a jam is gone round, not dodged back and forth)
        const got = this.host.reroute(a, { x: p[0], z: p[1], hard: false, why: "jam", cost: 40 * jam.n * jam.slow });
        if (got === "changed") r.ways = (r.ways || 0) + 1;
        this.count(`reroute_jam:${got}`);
        break;
      }
    }
    // Hopelessly late for it, and somewhere nearer would do: there instead.
    if (!r.act && Number.isFinite(a.due) && this.host.alternatives && this.host.setDestination) {
      const eta = (a.remaining || 0) / Math.max(0.5, r.pace * NPC.late_pace), late = now + eta - a.due;
      if (late > 300 && !r.subbedLate) for (const alt of this.host.alternatives(a) || []) {
        const d = Math.hypot(alt.x - r.x, alt.z - r.z) * 1.3;
        if (d < (a.remaining || 0) * 0.6 && !r.tried.has(keyOf(alt.id))) { r.tried.set(keyOf(alt.id), now); r.subbedLate = true; if (this.host.setDestination(a, alt)) { this.count("substituted:late"); this.lifeCount("substitute", "execute"); break; } }
      }
    }
    // The place they are going, known full or shut before they get there: somewhere else.
    if (!r.act && a.dest && a.remaining > 12 && a.remaining < 80 && !r.checkedDest) {
      const occ = this.occupancyOf(a.dest);
      if (occ && (occ.open === false || (this.roomIn(a.dest, occ) <= 0 && (this.queues.get(a.dest.id)?.list.length || 0) >= NPC.queue_most))) { r.checkedDest = true; this.elsewhere(r, occ.open === false ? "shut" : "full"); }
    }
    if (r.act || ROADLIKE[r.kind]) return;
    // Someone they know close by, and both with the time for it: a word, where there is room.
    if (this.host.tie) {
      let friend = null, bond = 0;
      this.near(r.x, r.z, 7, (o) => {
        if (o === r || o.act || ROADLIKE[o.kind] || o.key < r.key) return;          // (the pair is weighed once, by the one first in name)
        if (now < (r.deferred.get(o.key) || 0)) return;
        const b = this.host.tie(r.host, o.host) || 0;
        if (b > bond) { bond = b; friend = o; }
      });
      if (friend) this.meet(r, friend, bond);
    }
    // Tired, and a place to sit: a rest.
    if (!r.act && (a.tired || 0) > 0.6 && this.urgencyOf(r) < 0.5) {
      const spot = this.findSpot(r, "sit", r.x, r.z, 8);
      if (spot) this.propose(r, { kind: "sit", spot, why: "resting", for_s: NPC.min_s.sit });
    }
    // Something going on worth a look.
    const ev = this.ctx?.event;
    if (!r.act && ev && Math.hypot(ev.x - r.x, ev.z - r.z) < (ev.r || 20)) {
      const spot = this.findSpot(r, "watch", r.x, r.z, 5);
      if (spot) this.propose(r, { kind: "watch", spot, why: "watching", draw: ev.draw ?? 0.7, for_s: NPC.min_s.watch + 15 });
    }
  }
  //: Two who know each other stop for a word: only if each would rather (their own utility over
  //: the threshold) and there is a place for the two of them that both can reach, with room. If
  //: not, it is put off. Returns {ok, a, b} or {ok: false, reason}.
  meet(a, b, bond, len_s = 30) {
    this.lifeCount("talk", "propose"); this.lifeCount("talk", "propose");
    const defer = (reason, s = 60) => { a.deferred.set(b.key, this.now + s); b.deferred.set(a.key, this.now + s); this.count(`meet_deferred:${reason}`); return { ok: false, reason }; };
    if (a.act || b.act) return defer("busy", 20);
    if (ROADLIKE[a.kind] || ROADLIKE[b.kind]) return defer("in_the_road", 10);
    const ua = this.score(a, "talk", { bond }), ub = this.score(b, "talk", { bond });
    if (ua < NPC.interrupt || ub < NPC.interrupt) return defer("not_worth_it", 120);
    const place = this.meetingPlace(a, b);
    if (!place) return defer("no_place_with_room", 45);
    const pa = this.propose(a, { kind: "talk", spot: place.a, with: b.key, bond, why: "talking", for_s: len_s });
    if (!pa.ok) return defer(pa.reason, 30);
    const pb = this.propose(b, { kind: "talk", spot: place.b, with: a.key, bond, why: "talking", for_s: len_s });
    if (!pb.ok) { this.end(a, "abort", "other_could_not"); return defer(pb.reason, 30); }
    this.count("met");
    return { ok: true, a: place.a, b: place.b };
  }
  //: Whether two the host would have stop for a word (npc-mind.mjs) may, where they are: each
  //: on ground a word may be had on, with room left to pass -- or, failing that, with a place
  //: for the two of them close by (then: not here, soon). Nothing is begun: the host stands
  //: them. {ok} or {ok: false, reason, soon}.
  canMeet(idA, idB) {
    const a = this.rec(idA), b = this.rec(idB);
    this.lifeCount("talk", "propose");
    const no = (reason, soon = false) => { this.lifeCount("talk", "invalid"); this.count(`meet_refused:${reason}`); return { ok: false, reason, soon }; };
    if (!a || !b) {
      // (One of them is not one the engine has -- indoors, far off: only the ground is checked.)
      for (const q of [a, b]) if (q && NOSTOP[q.kind]) return no(`no_talk_on_${KIND_NAME[q.kind]}`);
      return { ok: true };
    }
    for (const q of [a, b]) {
      const v = this.validate(q, "talk", q.x, q.z);
      if (!v.ok) return no(v.reason, Boolean(this.meetingPlace(a, b)));
    }
    if (this.passageAt(a.x, a.z, this.map.widthAt(a.x, a.z), a, a.r * 2 + b.r * 2 + 0.05) < NPC.min_passage_m) return no("blocks_passage", Boolean(this.meetingPlace(a, b)));
    this.lifeCount("talk", "validate"); this.count("meet_allowed");
    return { ok: true };
  }
  //: Where ``id`` may stand for ``kind`` at or near a point: the point itself when it is a place
  //: for it, else the nearest that is, else null (for the host's own stops: a look at something).
  standNear(id, x, z, kind = "stop") {
    const r = this.rec(id);
    if (!r) return NOSTOP[this.map.kindAt(x, z)] ? null : { x, z };
    if (this.validate(r, kind, x, z).ok) return { x, z };
    this.count(`stand_moved:${kind}`);
    // (From a roadway there is no walk to it that is not over roadway: the nearest, however reached.)
    return this.findSpot(r, kind, x, z, NPC.spot_reach_m, null, null, true) || this.findSpot(r, "wait", x, z, NPC.spot_reach_m, null, null, true);
  }
  //: The same, asked by the host for two it would have stop (npc-mind.mjs): by their ids.
  mayMeet(idA, idB, bond = 0.8, len_s = 30) {
    const a = this.rec(idA), b = this.rec(idB);
    if (!a || !b) return { ok: false, reason: "not_near" };
    return a.key < b.key ? this.meet(a, b, bond, len_s) : this.meet(b, a, bond, len_s);
  }

  // ---- every step: the constraints on moving ---------------------------------------------------
  //: Each step, for each: never held where nobody may stand; never walked into a body.
  constrain(r, dt) {
    const c = r.cmd, k = this.map.kindAt(r.x, r.z);
    r.kind = k;
    c.brake = false;
    if (c.hold && NOSTOP[k]) { c.hold = false; this.count("moved_on_from_no_stop"); }
    if (c.hold) return;
    // The way they are going this step: to the place they were sent, or on along their way.
    let dx = r.scan.hx, dz = r.scan.hz;
    if (c.goto) { const gx = c.goto.x - r.x, gz = c.goto.z - r.z, g = Math.hypot(gx, gz); if (g > 1e-3) { dx = gx / g; dz = gz / g; } }
    else {
      // (Stepping to a side as they go: the way they move is toward a point a pace on, that far over.)
      const over = clamp(c.side - this.sideNow(r), -0.9, 0.9);
      if (Math.abs(over) > 0.05) { const gx = dx * 0.7 - dz * over, gz = dz * 0.7 + dx * over, g = Math.hypot(gx, gz); dx = gx / g; dz = gz / g; }
    }
    const reach = 0.3 + Math.max(0.3, r.speed) * 0.3;
    // Held up a moment already, by people and not by choice: past them shoulder to shoulder,
    // slowly, where there is that much room -- as people do in a crowd -- rather than stood for ever.
    const squeeze = (r.still > NPC.squeeze_after_s && (!r.act || c.goto !== null)) || this.now < (r.squeezeUntil || 0);
    const body = squeeze ? NPC.core_m : r.r;
    if (squeeze) c.pace = Math.min(c.pace, NPC.squeeze_pace);
    this.near(r.x + dx * 0.5, r.z + dz * 0.5, 1.4, (o) => {
      if (o === r) return;
      const ox = o.x - r.x, oz = o.z - r.z, ahead = ox * dx + oz * dz, lat = Math.abs(ox * dz - oz * dx);
      if (squeeze ? ahead > 0.02 && ahead < body * 2 + 0.25 && lat < body * 2 + 0.02 : ahead > 0.05 && ahead < r.r + o.r + reach && lat < r.r + o.r + 0.02) {
        if (squeeze) { c.brake = true; return true; }
        // Two who would each brake for the other (merging into one file, meeting at an angle):
        // the one earlier in name goes, slowly; the other waits. Neither stands for ever.
        if (!o.cmd.hold && !o.act && r.key < o.key && ahead > r.r + o.r + 0.12) {
          let ex = o.scan.hx, ez = o.scan.hz;
          if (o.cmd.goto) { const gx = o.cmd.goto.x - o.x, gz = o.cmd.goto.z - o.z, g = Math.hypot(gx, gz); if (g > 1e-3) { ex = gx / g; ez = gz / g; } }
          const back = -(ox * ex + oz * ez), side = Math.abs(ox * ez - oz * ex);
          if (back > 0.05 && back < r.r + o.r + 0.6 && side < r.r + o.r + 0.02) { c.pace = Math.min(c.pace, 0.2); return; }
        }
        c.brake = true; return true;
      }
    });
  }

  // ---- what it has done ----------------------------------------------------------------------
  stats() {
    const p95 = (list) => { if (!list.length) return 0; const s = Float64Array.from(list).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]; };
    const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
    return {
      agents: this.recs.size, ground_bytes: this.map.bytes, ground_asked: this.map.asked, reserved: this.reserved.size, pairs: this.pairs.size, queues: this.queues.size,
      counts: Object.fromEntries([...this.counts].sort((a, b) => (a[0] < b[0] ? -1 : 1))), life: this.life,
      decide_ms: { aware_p95: p95(this.times.aware), aware_mean: mean(this.times.aware), aware_n: this.times.aware.length, review_p95: p95(this.times.review), review_mean: mean(this.times.review), review_n: this.times.review.length },
    };
  }
}

//: Whether a point lies in the way of whoever asked for it to be cleared: within a pace of their
//: line, over the next few metres of it.
function inWay(q, x, z) {
  const dx = x - q.x, dz = z - q.z, along = dx * q.hx + dz * q.hz;
  return along > -0.6 && along < (q.len || 5) && Math.abs(dx * q.hz - dz * q.hx) < 1.0;
}
const SPOT_OFFSETS = new Map();
//: The squares about a point, nearest first (ties in a fixed order), out to ``reach`` m.
function spotOffsets(reach) {
  let list = SPOT_OFFSETS.get(reach);
  if (list) return list;
  list = [];
  const n = Math.ceil(reach / 0.5);
  for (let i = -n; i <= n; i += 1) for (let j = -n; j <= n; j += 1) { const d = Math.hypot(i, j) * 0.5; if (d <= reach) list.push({ i, j, d }); }
  list.sort((a, b) => a.d - b.d || a.i - b.i || a.j - b.j);
  SPOT_OFFSETS.set(reach, list);
  return list;
}

export function createEngine(options) { return new Engine(options); }
