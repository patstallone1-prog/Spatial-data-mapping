// The living city run headless for Unreal (docs/146-unreal-live-city.md): the page's own people
// and traffic -- fleet.mjs Roster, City and Drivers, transit.mjs's timetabled Muni buses with
// service-traffic.mjs keeping them behind what is in their lane -- on the game's clock (clock.mjs:
// a day in 72 real minutes), round wherever the Unreal player is.
//
// It is view.mjs's frame (tick + frameCity) with the drawing taken out: the scan once a second
// (or on moving 40 m), each person where their day has them (City.personAt), each car parked
// where it stands or along its leg -- driven by the rules (Drivers.step) within SIM_M of the
// player, braking for them and for everyone on foot, and placed by its day further off -- and the
// buses by the timetable, held up by the traffic ahead. Those on foot near the player walk as the page
// has them walk (walkers.mjs: the walk rails). What is only the page's (the detail tiers, the crash
// scenes, the police) is not run: Unreal draws whatever this says, where it says.
//
// ``now``: the real clock (ms), injected so a run can be repeated exactly (tests/live_city_sidecar.test.mjs).
import { actOf } from "./play.mjs";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { clockOf, fleetTime } from "../../docs/city/clock.mjs";
import { BIKE_DIMS, BIKE_TOP_MS, City, Drivers, PARK_LANE, PULL, Roster, TRAFFIC, alongBackOut, edgeKey, junctionAt, segOf, signalAt } from "../../docs/city/fleet.mjs";
import { DrawnNav } from "../../docs/city/drawn-nav.mjs";
import { BIKE_LANE, DRIVE_LANE, SPEED_MS, alongRoute, hash32, setDrawnNav, setLaneIslands } from "../../docs/city/people.mjs";
import { SERVICE, lagFor, letOn, paceFor, wayAhead } from "../../docs/city/service-traffic.mjs";
import { buildLines, busesAt, prepareBusTracks } from "../../docs/city/transit.mjs";
import { carId } from "../../docs/city/cars.mjs";
import { VEHICLE_DIMS, bodyOf, paintOf } from "../../docs/city/vehicles.mjs";
import { tell } from "./told.mjs";
import { Watch } from "../../docs/city/watch.mjs";
import { REGION, ROOT } from "./district.mjs";
import { racksOf, stood } from "./bikes.mjs";
import { SolidStreet } from "./solid-street.mjs";
import { Knots } from "./knots.mjs";
import { into, intoBoxes, outline } from "../../docs/city/way-through.mjs";
import { LIVERY } from "./models.mjs";
import { readStripes } from "./stripes.mjs";
import { readWalks } from "./block-walks.mjs";
import { courtSeat } from "./play-court.mjs";
import { bagCarried } from "./street-bags.mjs";
import { SidewalkCrowd } from "./crowd.mjs";
import { Walkers } from "./walkers.mjs";

//: Cars nearer the player than this are driven by the rules (view.mjs SIM_M).
//: How far behind the feet's point the hips are in the captured "Sit" (m): 0.24 in her, 0.29 in him.
const SIT_BACK_M = 0.26;
//: Where somebody sitting (or stood before their chair) has their feet: ahead of the seat's middle by that. A heading faces
//: (-sin, -cos): it was added, and everyone sat half a metre back, through the backs of their chairs (30 December 2026).
export const feetOf = (q, sits) => { const by = sits ? SIT_BACK_M : 0; return { x: q.x - Math.sin(q.yaw || 0) * by, z: q.z - Math.cos(q.yaw || 0) * by }; };
export const SIM_M = 240;
//: The traffic lights sent (m from the player), and in how many bearings each junction's are given.
const LIGHTS_M = 260;
export const LIGHT_WAYS = 16;
//: The player walks on at the pace last said for at most this long while no news of them comes (s).
const AHEAD_S = 0.35;
//: Where City mode starts you when Unreal has not said where it is: Chestnut and Fillmore
//: (module 30 CITY_AREA.start).
export const START_LONLAT = [-122.4363, 37.8008];
//: The most people and vehicles a snapshot lists, the nearest first (Unreal pools as many: docs/146).
//: Someone has a body only within ``people_m`` of the player, a car within ``reach_m``: past that a
//: person is a few pixels high and is kept as what they are, a day's plan. Those a scan finds past
//: ``people_m`` and ``far_margin_m`` are looked at every ``far_every_ms`` and not every step; past
//: ``scan_reach_m`` nobody is worked out at all until you come near (their plan says where they are).
export const LIMITS = Object.freeze({ people: 140, people_m: 150, far_margin_m: 70, far_every_ms: 3000, vehicles: 140, reach_m: 280, scan_reach_m: 330, parked_m: 200, scan_every_ms: 1000, rescan_m: 40 });
// (80 and 160 m, and 5 more: somebody let out just past the line was first drawn just inside it.)
export const WATCHED = Object.freeze({ round_m: 85, ahead_m: 165, half_deg: 75 });
//: How long a step may spend on a sliced pass (ms).
//: (Till the first pass is in there is nobody in the street to keep up with: more of each step goes to it.)
const SCAN_STEP_MS = 40, FIRST_SCAN_MS = 90;
//: Real minutes into a game day by which the last walk home of the night before is over.
const HOME_BY_MIN = 20;
//: From this long before midnight (real minutes) the next day of those in the street is planned, for this long a step (ms).
const AHEAD_MIN = 2.5, AHEAD_MS = 3;
const driven = (v) => ({ id: v.id, x: v.x, z: v.z, yaw: v.yaw || 0, speed: v.speed || 0, length: (VEHICLE_DIMS[v.model] || VEHICLE_DIMS.sedan)[2] });
//: A car further than this from you may be set back a few metres as it comes into the rules (watch.mjs, fleet.mjs ``setBack``).
const FAR_ENOUGH_M = 120;
//: One seen from nearer than this is never kept out for the street being full: past it a car more is a dot at the street's end. (Let in
//: from anywhere in sight, those that had gone by the timetable through the queues were a quarter more cars in the same streets.)
const GATE_SEEN_M = 200;
//: How far ahead a bus looks along the way it will go, and how short of what is in it it stops.
const BUS_AHEAD = { steps: 5, every_ms: 600, short_m: 1.2 };
//: How far into a park lane the eased ends of a leg go (view.mjs EASE_M).
const EASE_M = 7;
//: Where the sidecar keeps less than the page (rules.json density; otherwise the page's own): it
//: runs beside Unreal on a 16 GB Mac. The residents looked at each pass are always those whose
//: home or work is within the scan's reach and ``scan_ring_m`` (the page does so only past 30,000
//: followed). The visitors driving through are 6,000 and not 15,000, and 0.75 of their trips are
//: driven in sight and not 0.3 -- the same through traffic on the street (15,000 x 0.3 = 6,000 x
//: 0.75), each visitor's day planned for a third as many visitors (their plans were most of the
//: heap). Every day in sight stays planned (``plans_max`` above the ~24,000 a pass looks at: below
//: it, each pass planned everyone again), and a day's plans are let go when the game's day turns.
export const SIDECAR_DENSITY = Object.freeze({ scan_ring_over: 0, scan_ring_m: 350, visitors_max: 6000, through_driven: 0.75, plans_max: 32000 });
//: The rules as the sidecar runs them: the page's, with SIDECAR_DENSITY over its density.
export function sidecarRules(R, density = SIDECAR_DENSITY) {
  const out = Object.create(Object.getPrototypeOf(R));
  Object.defineProperties(out, Object.getOwnPropertyDescriptors(R));
  out.density = { ...(R.density || {}), ...density };
  return out;
}

const json = (path) => JSON.parse(readFileSync(resolve(ROOT, path), "utf8"));
const optionalJson = (path) => { try { return json(path); } catch { return null; } };
const round = (v, k = 100) => Math.round(v * k) / k + 0;
const wrapYaw = (a) => { let y = a % (Math.PI * 2); if (y > Math.PI) y -= Math.PI * 2; if (y < -Math.PI) y += Math.PI * 2; return y; };

//: What the city ``c`` keeps of the days before ``day``, let go: by where each list's key has the day, from its end (a person's own name has colons in it).
const DAY_IN = { plans: -1, _base: -1, _meet: -1, _meetC: -1, shopBooks: -1, admitted: -3 };
export function forgetDays(c, day) {
  let n = 0;
  for (const [name, at] of Object.entries(DAY_IN)) for (const k of [...(c[name]?.keys() || [])]) if (Number(String(k).split(":").at(at)) < day) { c[name].delete(k); n += 1; }
  return n;
}

export class LiveCity {
  //: ``district``: from district.mjs loadDistrict. ``seed``: the roster's (the page's region name,
  //: so these are the page's people). ``transit``: false to run without the buses. ``ground``: the
  //: roadway, kerbs and stalls as drawn (ground.mjs readGround), or null.
  constructor({ R, district, seed = REGION, now = () => Date.now(), transit = true, sliced = false, planMs = null, density = SIDECAR_DENSITY, ground = null, log = () => {} }) {
    if (density) R = sidecarRules(R, density);
    //: ``sliced``: the pass a slice a step (the server, which must keep answering), not whole.
    //: ``planMs``: a step's allowance for working out new routes (fleet.mjs budgetPlans; the page's is
    //: 4 ms a frame): whoever is left is worked out on a later step. Null (the tests): no limit, so a
    //: run is the same every time.
    this.R = R; this.district = district; this.now = now; this.log = log; this.sliced = sliced; this.scanning = false; this.planMs = planMs;
    this.lastCarAt = new Map();
    //: Who was last seen well past everyone with a body, and when (framePeople).
    this.farSeen = new Map(); this.watch = new Watch(); this.toldTo = Infinity; this.toldIds = null; this.focusWas = null; this.jumped = false; this.tracked = null;
    this.gatedLegs = new Map(); this.blocks = null; this.gate = { turned: 0 };
    this.F = district.frame;
    this.CLOCK = clockOf(R);
    this.fleetAt = (ms) => fleetTime(this.CLOCK, ms, R.clock.zone);
    const [sx, sz] = this.F.fromLonLat(START_LONLAT[0], START_LONLAT[1]);
    //: The player as Unreal last said: page metres (x east, z south), yaw (the page's: 0 facing -z).
    this.player = { x: sx, z: sz, y: null, yaw: 0, look: 0, speed: 0, vx: 0, vz: 0, driving: false, at: 0, said: false };
    const streets = district.streets;
    // The streets as wide as they are drawn (view.mjs), where the ground was drawn (ground.mjs).
    // The lanes, stop bars, crossings and islands as they are painted (view.mjs buildDistrict); none
    // where none was saved: never another city's left from before.
    setLaneIslands(ground?.islands || null);
    const nav = setDrawnNav(ground?.drawn ? new DrawnNav(ground.drawn) : null);
    if (nav) log(`live city: ${nav.stats.ways} streets as painted, ${nav.stats.lineSegs} pieces of paint, ${nav.stats.bars} stop bars, ${nav.stats.crossings} crossings`);
    if (ground) log(`live city: ${streets.calibrate(ground.kerbAt)} streets' widths from the drawn kerbs`);
    const roster = new Roster(R, { seed, toLonLat: this.F.toLonLat });
    // City mode's whole area: the homes round you housed, not all at once (view.mjs; fleet.mjs
    // setRing). (Every home in the ring at once -- no time budget -- so a run is the same each time.)
    if (R.density?.house_ring_m) roster.setRing(this.player, { house: R.density.house_ring_m, keep: R.density.keep_ring_m ?? R.density.house_ring_m * 1.5, budgetMs: Infinity });
    roster.add(district.places);
    // The turn law by the game's weekday and hour (view.mjs applyTurnLaw).
    const turnRules = optionalJson("docs/city/turn-rules.json");
    if (turnRules && streets.applyTurnRules) {
      try { streets.ruleClock = this.lawClock(); streets.turnLaw = streets.applyTurnRules(turnRules, (lon, lat) => this.F.fromLonLat(lon, lat)); } catch (error) { log(`turn rules: ${error.message}`); }
    }
    this.lawAt = 0;
    this.roster = roster; this.streets = streets;
    const D = new Drivers(streets, { ...TRAFFIC, main_green_share: R.traffic?.main_green_share ?? 0.5 });
    D.laneCap = R.density?.lane_block_cap || 0;
    this.drivers = D;
    const delay = (v, leg, day) => (D.delays && !D.delays.size ? 0 : (D.delayOf(City.legKey(v, leg, day)) || 0) / 60);
    const city = new City(R, roster, streets, { seed, timeAt: this.fleetAt, delay });
    city.through = R.density?.through_driven ?? 0.3;
    this.city = city;
    // (Nobody near you, or before you as you look, is gone or comes from nowhere by a trip out of sight: fleet.mjs walkedInSight.)
    city.watched = (x, z, near) => this.watched(x, z, near); this.lastFootAt = new Map(); this.noWay = new Set();
    city.drawnPerson = (id) => { const q = this.lastFootAt.get(id); return q && this.drawnMs - q.ms < 2500 ? q : null; };
    city.drawnCar = (id) => { const q = this.lastCarAt.get(id); return q && this.drawnMs - q.ms < 2500 ? q : null; };
    // Nobody goes over a street where no stripes are painted (docs/226): the paint as it is in Unreal's map, and the ways by it.
    const stripes = ground ? readStripes() : null;
    city.striped = stripes && readWalks(undefined, { stripes, onRoad: ground.onRoad, streets, inWall: (x, z) => Boolean(city.footprintAt(x, z)) });
    // (Unreal's sitting is on a seat; there is none on a lawn: events.mjs.)
    city.lawnSeats = false;
    // (A sidewalk takes so many: crowd.mjs. Whoever is in sight already stays.)
    // (Nobody parks on a crossing as it is painted: 8 of 343 did, 2 January 2027, for the kerb's rules know only the map's.)
    if (stripes) city.onStripes = (x, z, ax, az, halfLen, width) => stripes.under(x, z, ax, az, halfLen, width);
    this.crowd = city.striped && new SidewalkCrowd(city.striped);
    if (this.crowd) city.tooFull = (id, pave, d) => !this.walkers?.drawn.has(id) && this.crowd.full(pave, d);
    if (ground) { city.setKerbside(ground); city.setLots(ground.stalls); }
    if (ground) { const racks = racksOf(this, ground, optionalJson("docs/bike-racks.json")?.racks || []); const { racks: free, standing } = stood(racks); this.standing = standing; city.setRacks(free); log(`live city: ${racks.length} bicycle racks as drawn, ${standing.length} bicycles at them`); }
    const n = streets.closeThroughBuildings?.((x, z) => Boolean(city.footprintAt(x, z))) || 0;
    // The visitors' cars and the commuters (view.mjs: so many to a place by how busy it is).
    const [lon, lat] = this.F.toLonLat(this.player.x, this.player.z);
    const busy = Math.max(R.density?.default?.traffic ?? 1, ...((R.density?.hotspots || []).filter((h) => lat >= h.bbox[0] - 0.01 && lat <= h.bbox[2] + 0.01 && lon >= h.bbox[1] - 0.01 && lon <= h.bbox[3] + 0.01).map((h) => h.traffic || 1)));
    roster.visitorsUpTo(Math.min(R.density?.visitors_max ?? 5000, Math.round(roster.places.size * (R.density?.visitors_per_place ?? 0.8) * busy)));
    roster.commutersUpTo(R.density?.commuters?.count ?? 0);
    // The real bus routes and Muni's timetable (view.mjs makeLines), the stops within the area.
    this.lines = [];
    if (transit) {
      const stops = optionalJson("docs/transit-stops.json")?.stops || [], timetable = optionalJson("docs/city/muni-routes.json");
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const p of roster.list) { x0 = Math.min(x0, p.x); z0 = Math.min(z0, p.z); x1 = Math.max(x1, p.x); z1 = Math.max(z1, p.z); }
      const near = stops.filter((s) => { const [x, z] = this.F.fromLonLat(s.lon, s.lat); return x > x0 - 100 && x < x1 + 100 && z > z0 - 100 && z < z1 + 100; });
      try { this.lines = buildLines(R, near, streets, (a, b) => this.F.fromLonLat(a, b), timetable?.lines ? timetable : null); } catch (error) { log(`bus lines: ${error.message}`); }
      city.setLines(this.lines);
    }
    this.walkers = new Walkers({
      walkEnds: (...a) => city.walkEnds(...a), holdWalk: (...a) => city.holdWalk(...a), lagOf: (key) => city.walkLags.get(key)?.lag || 0,
      wallAt: (x, z) => Boolean(city.footprintAt(x, z)), roadAt: (x, z) => Boolean(city.kerbside?.onRoad?.(x, z)), racedAt: (x, z, side) => Boolean(this.play?.race?.comesBy?.(x, z, side)), signalAt: (node, bearing, t) => signalAt(streets, node, bearing, t),
    });
    this.solid = new SolidStreet(this); this.wreckOf = new Map(); this.setAlong = new Map(); this.parkedNow = []; this.ease = (route, d, p, steered) => this.easeToSpots(route, d, p, { steered });
    this.busLag = new Map(); this.busMem = new Map(); this.knots = new Knots(this.drivers); this.signalNodes = null;
    this.scan = { people: [], vehicles: [] }; this.warm = false; this.scanAt = { x: Infinity, z: Infinity, ms: -Infinity };
    this.play = null; this.hits = [];
    this.people = []; this.vehicles = []; this.buses = []; this.lastMs = null; this.frames = 0;
    this.legRoutes = new Map();
    log(`live city: ${roster.people.size} residents housed, ${roster.vehicles.size} vehicles (${roster.visitors.size} visitors', ${roster.commuters.size} commuters'), ${roster.places.size} places, ${this.lines.length} bus routes${n ? `, ${n} pieces of street through buildings not driven` : ""}`);
  }
  //: The turn law's clock: the game's weekday (Monday 0) and hour (view.mjs lawClock).
  lawClock(ms = this.now()) { const tt = this.fleetAt(ms); return { day: ((tt.weekday ?? 3) + 6) % 7, hour: (tt.gameMinute ?? 720) / 60 }; }

  //: Where the player is (page metres; from Unreal's cm by the plugin). Traffic yields to them and
  //: the street round them is the one kept.
  setPlayer({ x, z, y = null, yaw = 0, look = null, speed = 0, vx = 0, vz = 0, driving = false, how = null, did = null } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    Object.assign(this.player, { x, z, vx: Number.isFinite(vx) ? vx : 0, vz: Number.isFinite(vz) ? vz : 0, y: Number.isFinite(y) ? y : null, yaw: Number.isFinite(yaw) ? yaw : 0, speed: Number.isFinite(speed) ? speed : 0, driving: Boolean(driving), look: Number.isFinite(look) ? look : Number.isFinite(yaw) ? yaw : 0, at: this.now(), said: true,
      // (In the water, climbing or in the air, and how often so far: able.mjs.)
      how: ["swim", "dive", "climb", "air"].includes(how) ? how : null, did: did && Number.isFinite(did.jumps) && Number.isFinite(did.climbs) ? { jumps: did.jumps, leaps: Number(did.leaps) || 0, climbs: did.climbs, rise: Number(did.rise) || 0 } : null });
    return true;
  }

  //: Where nobody and no car comes from nowhere or is gone (fleet.mjs walkedInSight): all round you, and further the way you look.
  watched(x, z, near = false) {
    const P = this.player, dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz); if (d < WATCHED.round_m) return true;
    return !near && d < WATCHED.ahead_m && (dx * -Math.sin(P.look) + dz * -Math.cos(P.look)) > d * Math.cos(WATCHED.half_deg * Math.PI / 180);
  }

  //: Whether a car (lastCarAt's) is drawn where you look: then it is never turned away.
  watchedCar(q, ms) { return Boolean(q && Math.min(ms, this.drawnMs) - q.ms < 2000 && this.watched(q.x, q.z)); }

  //: Where the player is by now: where they were last said to be, and on from there at the pace they
  //: were going (what is told is a tenth of a second old, more on a slow frame).
  playerAt(ms) {
    const P = this.player, s = Math.max(0, Math.min(AHEAD_S, (ms - P.at) / 1000));
    return { x: P.x + P.vx * s, z: P.z + P.vz * s, yaw: P.yaw, speed: P.speed };
  }

  //: One step of the street to real time ``ms`` (default: now). Returns the snapshot.
  step(ms = this.now()) {
    const dt = this.lastMs === null ? 0.1 : Math.max(0, Math.min(0.25, (ms - this.lastMs) / 1000)), stage = this.faults ? (name, run, otherwise) => this.faults.stage(name, run, otherwise) : (_, run) => run();   // (parts.mjs; without it a fault is thrown, as in the tests)
    // (The game stood still, or it is another hour: what was drawn is no measure of what may be now. Without this every car parked
    // near you was "not drawn a moment ago", and kept back, until you went away.)
    if (this.lastMs !== null && Math.abs(ms - this.lastMs) > 10_000) { this.city.lookAfresh?.(); this.noWay.clear(); }
    this.lastMs = ms; this.frames += 1;
    const focus = { x: this.player.x, z: this.player.z }, c = this.city;
    // (Set down somewhere else -- a cab, a hospital -- everybody is looked at afresh.)
    this.jumped = Boolean(this.focusWas) && Math.hypot(focus.x - this.focusWas.x, focus.z - this.focusWas.z) > 30;
    this.focusWas = focus;
    const tt = this.fleetAt(ms), tsec = ms / 1000;
    stage("who is about", () => {
    // The homes round you housed and those far off let go -- never one whose people are in sight.
    if (this.roster.ring) {
      const seen = new Set();
      for (const e of this.scan.people) seen.add(e.p?.id);
      for (const e of this.scan.vehicles) { seen.add(e.v?.id); if (e.v?.owner) seen.add(e.v.owner); }
      this.roster.houseNear(focus, seen);
    }
    if (ms - this.lawAt > 15000 && this.streets.ruleBan) { this.lawAt = ms; try { this.streets.setRuleClock(this.lawClock(ms)); } catch { /* the law as it was */ } }
    // The full pass once a second, or on moving 40 m (view.mjs tick).
    if (!this.scanning && (ms - this.scanAt.ms >= LIMITS.scan_every_ms || Math.hypot(focus.x - this.scanAt.x, focus.z - this.scanAt.z) > LIMITS.rescan_m)) {
      this.scanAt = { x: focus.x, z: focus.z, ms };
      if (this.sliced) { c.scanBegin(ms, focus, LIMITS.scan_reach_m, LIMITS.parked_m); this.scanning = true; }
      else { this.scan = c.scan(ms, focus, LIMITS.scan_reach_m, LIMITS.parked_m); this.warm = true; }
    }
    if (this.scanning) {
      // A slice at a time, up to SCAN_STEP_MS a step, so the server keeps answering (the first pass,
      // with nobody yet out, planning everyone's day, takes some seconds).
      const t0 = performance.now(), most = this.warm ? SCAN_STEP_MS : FIRST_SCAN_MS;
      for (let done = null; !done && performance.now() - t0 < most;) {
        done = c.scanMore(2500);
        if (done) { this.scan = done; this.scanning = false; this.warm = true; }
      }
    }
    // A new game day: the plans of the days before are let go (planOf keys them id:day), not kept to plans_max. Yesterday's
    // some minutes on, when its walks home are done: they go on past midnight (fleet.mjs stillOnTheWay).
    const over = tt.minute > HOME_BY_MIN ? tt.day : tt.day - 1;
    // And what those plans were made from: whom each would have met, what each asked at a shop's door, the shops' books. (Kept, they
    // were 100 MB a game day's end, in a helper that has a gigabyte.)
    if (this.keptFrom !== undefined && over !== this.keptFrom) forgetDays(c, over);
    this.keptFrom = over;
    this.planTomorrow(ms, tt);
    });
    this.day = tt.day;
    // The buses where the timetable has them, held up by what is ahead (view.mjs holdBuses).
    if (this.lines.length) stage("buses", () => {
      prepareBusTracks(this.lines, ms, focus.x, focus.z, LIMITS.reach_m + 150, 3);
      this.buses = busesAt(this.lines, ms, this.busLag, { x: focus.x, z: focus.z, r: LIMITS.reach_m + 40 }).filter((b) => Math.abs(b.x - focus.x) < LIMITS.reach_m && Math.abs(b.z - focus.z) < LIMITS.reach_m);
      this.holdBuses(dt, tsec);
    });
    if (this.planMs) c.budgetPlans(this.planMs);
    this.people = stage("people", () => { const on = this.framePeople(tt, tsec, dt, focus); this.crowd?.count(on, tt.ms); return on; }, () => this.people || []);
    if (this.planMs) c.budgetPlans(this.planMs);
    this.vehicles = stage("cars", () => this.frameVehicles(tt, tsec, dt, focus), () => this.vehicles || []);
    //: What becomes of the player, and of whoever they meet (play.mjs), over the street as it is.
    if (this.play) stage("you", () => this.play.step(dt, ms, tt, this.people, this.vehicles), () => this.play.plainly(this.people, this.vehicles));
    stage("nothing in another's place", () => {
    // Then nothing in another's place, whoever put it there (solid-street.mjs), and where each was seen.
    const mine = this.player.said && this.player.driving ? [{ id: "!you", model: this.play?.car.model || "sedan", x: this.player.x, z: this.player.z, yaw: this.player.yaw, speed: this.player.speed }] : [];
    this.solid.settle(this.vehicles.filter((v) => !v.hidden && !this.play?.elsewhere(v.id)), [...(this.play?.units || []), ...this.buses.map((b) => ({ id: b.id, model: "bus", x: b.x, z: b.z, yaw: b.yaw, speed: b.dwelling ? 0 : b.speed || 0 })), ...mine], focus, dt);
    });
    this.drawnMs = ms;
    for (const v of this.vehicles) { const q = this.lastCarAt.get(v.id); if (q) { q.x = v.x; q.z = v.z; q.yaw = v.yaw || 0; q.ms = ms; q.v = v.speed || 0; q.on = Boolean(v.routeRef); } else this.lastCarAt.set(v.id, { x: v.x, z: v.z, yaw: v.yaw || 0, ms, v: v.speed || 0, on: Boolean(v.routeRef) }); }
    for (const { e, pos } of this.people) { const q = this.lastFootAt.get(e.p.id); if (q) { q.x = pos.x; q.z = pos.z; q.yaw = pos.yaw || 0; q.ms = ms; } else this.lastFootAt.set(e.p.id, { x: pos.x, z: pos.z, yaw: pos.yaw || 0, ms }); }
    if (this.lastFootAt.size > 1000) for (const [id, q] of this.lastFootAt) if (ms - q.ms > 5000) this.lastFootAt.delete(id);
    if (this.lastCarAt.size > 2000) for (const [id, q] of this.lastCarAt) if (ms - q.ms > 5000) this.lastCarAt.delete(id);
    return this.snapshot(ms, tt);
  }

  //: The visitors in the street and at the wheel as the day ends have tomorrow planned before it comes, a few a step: planned
  //: at the stroke of midnight, they were not there till their turn came.
  planTomorrow(ms, tt) {
    const left = tt.toFleet ? tt.toFleet(1440) - tt.minute : Infinity, c = this.city;
    if (!(left > 0 && left < AHEAD_MIN) || !this.scan) return;
    const then = this.fleetAt(ms + left * 60_000 + 500), t0 = performance.now(), on = [...this.scan.people.map((e) => e.p), ...this.scan.vehicles.map((e) => c.roster.visitorOf(e.v.owner))];
    if (then.day === tt.day) return;
    for (const p of on) { if (!p?.visitor || c.plans.has(`${p.id}:${then.day}`)) continue; c.planOf(p, tt); c.planOf(p, then); if (performance.now() - t0 > AHEAD_MS) return; }
  }

  framePeople(tt, tsec, dt, focus) {
    const day = [], c = this.city, reach = LIMITS.people_m, far = reach + LIMITS.far_margin_m;
    let looked = 0, left = 0;
    for (const e of this.scan.people) {
      // Far off: where they were seen up to three seconds ago will do (nobody walks the margin in that).
      const seen = this.farSeen.get(e.p.id);
      if (seen !== undefined && tt.ms - seen >= 0 && tt.ms - seen < LIMITS.far_every_ms && !this.jumped) { left += 1; continue; }
      looked += 1;
      const seg = e.seg && tt.minute < e.seg.t1 && tt.minute >= e.seg.t0 ? e.seg : undefined;
      // (What they do next has begun since the last look: a walk out of sight is not shown for the moment till the next one.)
      if (!seg && e.seg) { const plan = c.planOf(e.p, tt), g = c.segNow(e.p, tt, plan); if (g?.unseen && !c.walkedInSight(e.p, g, plan, tt)) { c.hidden?.add(e.p.id); continue; } }
      let pos = null;
      try { pos = c.personAt(e.p, tt, seg, focus); } catch { pos = null; }
      // (Each at their own moment, so that they are not all looked at in one step.)
      if (pos && Math.hypot(pos.x - focus.x, pos.z - focus.z) > far) this.farSeen.set(e.p.id, seen === undefined ? tt.ms - (hash32(e.p.id, "far") % LIMITS.far_every_ms) : tt.ms);
      else if (seen !== undefined) this.farSeen.delete(e.p.id);
      if (!pos || pos.indoors || Math.hypot(pos.x - focus.x, pos.z - focus.z) > reach) continue;
      day.push({ e, pos });
    }
    this.tracked = { looked, left };
    if (this.farSeen.size > 4000) { const on = new Set(this.scan.people.map((e) => e.p.id)); for (const id of this.farSeen.keys()) if (!on.has(id)) this.farSeen.delete(id); }
    // Walked there as the page walks them: round you, waiting, turning on their feet (walkers.mjs).
    const cars = [];
    for (const v of this.vehicles) if (Math.abs(v.x - focus.x) < 160 && Math.abs(v.z - focus.z) < 160) cars.push(v);
    for (const b of this.buses) cars.push({ ...b, model: "bus", parked: false });
    if (this.player.said && this.player.driving) cars.push({ ...this.playerAt(tt.ms), model: "sedan", parked: false });
    for (const r of this.play?.race?.cars() || []) cars.push({ ...r, parked: false });
    this.walkers.setCars(cars);
    return this.walkers.step(day, this.player.said && !this.player.driving ? this.playerAt(tt.ms) : null, focus, dt, tt.ms, tsec);
  }

  frameVehicles(tt, tsec, dt, focus) {
    const c = this.city, D = this.drivers, out = [], sim = [], legOf = new Map(), R = this.R, watch = this.watch, keep = Math.max(LIMITS.reach_m + 15, this.toldTo + 60);
    watch.setYou(focus.x, focus.z, tt.ms, this.player.yaw);
    const limitAt = (model) => (cls) => { const top = SPEED_MS[cls || "residential"] * (model === "bus" || model === "box_truck" ? 0.8 : 0.95); return model === "bike" ? Math.min(BIKE_TOP_MS, top) : top; };
    const parkedAt = (base, spot) => Object.assign(base, { x: spot.x, z: spot.z, yaw: spot.yaw ?? 0, moving: false, parked: true, speed: 0, noseIn: [spot.street, spot.streetStall, spot.spot?.street].some((q) => q && typeof q === "object") });   // (A kerb place has its street's NAME there: taken for a stall, no two cars at a corner were ever set apart.)
    let gateLoads = null; this.parkedNow.length = 0; const race = this.play?.race?.busy ? this.play.race : null;
    for (const e of this.scan.vehicles) {
      const v = e.v, s0 = e.s;
      const base = { id: v.id, vehicle: v, model: v.model, shade: v.shade, plate: v.plate || null };
      // (Answering a call, taken by you, or a wreck: not on its round as well, driven unseen through the street and stopped for.)
      const gone = this.play?.elsewhere(v.id), wreck = this.play?.wrecks.get(v.id);
      if (gone) continue;
      if (wreck) { this.wreckOf.set(v.id, { ...base }); out.push(Object.assign(base, { x: wreck.x, z: wreck.z, yaw: wreck.yaw || 0, moving: false, speed: 0, wrecked: true })); continue; }
      // (No way leads from where it stands to where its day has it next: it stood there, and then it stood here. Not while you look.)
      if (this.noWay.has(v.id)) {
        const q = this.lastCarAt.get(v.id); if (this.watchedCar(q, tt.ms)) { out.push(parkedAt(base, q)); continue; }
        this.noWay.delete(v.id); this.lastCarAt.delete(v.id); c.hidden?.add(v.id); continue;
      }
      if (s0.state !== "driving") { out.push(this.settleIn(parkedAt(base, s0), tt.ms, dt)); continue; }
      let leg = s0.leg, route = null, key = null;
      if (s0.roam) {
        const owner = c.roster.people.get(v.owner), round0 = owner && c.roamDrive(owner, s0.leg, tt);
        if (!round0) {
          const pos = owner && c.personAt(owner, tt, undefined, focus);
          if (pos && pos.mode === "drive") { Object.assign(base, pos, { moving: true }); out.push(base); }
          continue;
        }
        leg = round0; route = round0.route; key = `${v.id}:${round0.key}`;
      } else {
        c._planDeferred = false;
        key = City.legKey(v, leg, tt.day);
        // (Far off and not on its way to you: where it was a moment ago will do -- watch.mjs.)
        const rest = D.stateOf(v.id) ? null : watch.rest(v.id, key, tt.ms); if (rest) { out.push(rest); continue; }
        try { route = c.legRoute(leg); } catch { route = null; }
        if (route) { if (this.legRoutes.size > 4000) this.legRoutes.clear(); this.legRoutes.set(v.id, { key, route }); }
        else { const kept = this.legRoutes.get(v.id); if (kept?.key === key) route = kept.route; }
      }
      if (!route || route.length < 1) {
        // Its route put off to a later step (planMs): where it was a moment ago (view.mjs).
        const was = !route && c._planDeferred && this.lastCarAt.get(v.id);
        if (was && tt.ms - was.ms < 2000) { Object.assign(base, { x: was.x, z: was.z, yaw: was.yaw, moving: false, speed: 0 }); out.push(base); }
        else if (!c._planDeferred && this.watchedCar(this.lastCarAt.get(v.id), tt.ms)) { this.noWay.add(v.id); out.push(parkedAt(base, this.lastCarAt.get(v.id))); }
        continue;
      }
      const dayStart = tt.ms - tt.minute * 60000;
      const startS = (dayStart + leg.t0 * 60000) / 1000, durS = Math.max(1, (leg.t1 - leg.t0) * 60);
      const sched = (ts) => Math.max(0, Math.min(1, (ts - startS) / durS)) * route.length;
      const unsched = (d) => startS + (d / route.length) * durS;
      const [w, , l] = v.bike ? BIKE_DIMS : VEHICLE_DIMS[v.model] || VEHICLE_DIMS.sedan;
      const lagged = sched(tsec - D.delayOf(key));
      const probe = alongRoute(route, lagged);
      const day = Math.hypot(probe.x - focus.x, probe.z - focus.z), state = D.stateOf(v.id), mine = state?.key === key, last = this.lastCarAt.get(v.id);
      // (Where it was last SEEN counts as well as where its day has it: held back in sight behind others, its day already
      // away down the street, it was driven by nobody and went through whoever it met.)
      const seen = last && last.on && tt.ms - last.ms < 2000 && lagged < route.length - 0.5 ? Math.hypot(last.x - focus.x, last.z - focus.z) : Infinity, off = Math.min(day, seen), pace = route.length / durS;
      if (watch.wants(v.id, route, mine ? state.d : lagged, mine ? Math.max(state.v, pace * 0.5) : pace, off, mine)) {
        // (Not onto a block already full each way: view.mjs laneGate. One you can make out is there already.)
        const stays = this.watchedCar(last, tt.ms); if (!state && !stays && !(seen < GATE_SEEN_M) && !this.laneGate(route, lagged, key, gateLoads ??= this.blockLoads(), off)) { c.hidden?.add(v.id); continue; }
        // (A race is driven here: most cars nobody sees are left off its course. play-race.mjs)
        if (!stays && race?.keepsOff(v.id, last?.x ?? probe.x, last?.z ?? probe.z, off)) { this.gatedLegs.set(key, true); c.hidden?.add(v.id); continue; }
        // (Into the rules where it was last seen: at its spot, or held back behind another by the last pass.)
        let drawn; if (!D.stateOf(v.id)) { const q = this.lastCarAt.get(v.id), w = route.startSpot; if (q && tt.ms - q.ms < 2000) drawn = { x: q.x, z: q.z, yaw: q.yaw, v: q.v || 0, off_m: 1.5, atSpot: Boolean(w) && !(q.v > 0.2) && Math.hypot(q.x - w.x, q.z - w.z) < 1.2 }; }
        sim.push({ drawn, setBack: !(seen < FAR_ENOUGH_M), light: Boolean(last) && watch.light(last.x, last.z, state?.v ?? pace), ease: v.bike ? null : this.ease, id: v.id, key, route, sched, unsched, limitAt: race?.limit(v.id) ? () => race.limit(v.id) : limitAt(v.model), cruise: Math.max(v.bike ? 3 : 4, (route.length / durS) * 1.35), length: l, width: w, unseen: this.unseen(v.id, D.stateOf(v.id), focus), bike: Boolean(v.bike) });
        legOf.set(v.id, { base, route });
      } else if (this.gatedLegs.has(key) && off < keep && lagged > 0.05 && lagged < route.length - 0.5) {
        // (Kept out of sight on this trip, the street being full: out of sight till it is well away. Let out at the line it was set
        // back behind those it had gone through, and stood for a moment in a queue 80 m nearer to you.)
        continue;
      } else if (lagged >= route.length - 0.5) out.push(parkedAt(base, route.endSpot || alongRoute(route, route.length, PARK_LANE)));
      else if (lagged <= 0.05) out.push(parkedAt(base, route.startSpot || alongRoute(route, 0, PARK_LANE)));
      else {
        const pos = this.easeToSpots(route, lagged, alongRoute(route, lagged, v.bike ? BIKE_LANE : DRIVE_LANE));
        Object.assign(base, pos, { moving: true, speed: route.length / durS, ends: Math.min(lagged, route.length - lagged), routeRef: route, routeD: lagged, routeSide: v.bike ? BIKE_LANE : DRIVE_LANE });
        if (!s0.roam) watch.setRest(v.id, key, base, pace, off, tt.ms, keep);
        out.push(base);
      }
    }
    // (A wreck is in the street until it is towed. Its trip over, the day's list left it out, cars drove into where it
    // stood, and it was back in them at the next pass: docs/172.)
    if (this.wreckOf.size) { const seen = new Set(out.map((v) => v.id)); for (const [id, base] of this.wreckOf) { const w = this.play?.wrecks.get(id); if (!w) this.wreckOf.delete(id); else if (!seen.has(id) && !this.play.elsewhere(id)) out.push({ ...base, x: w.x, z: w.z, yaw: w.yaw || 0, moving: false, speed: 0, wrecked: true }); } }
    // Driven by the rules: the player (on foot, or their car) and everyone on foot near are braked for.
    const obstacles = [], blockers = [], { x: yx, z: yz } = this.playerAt(tt.ms), you = { x: yx, z: yz };
    if (this.player.said && !this.player.driving) obstacles.push({ id: "me", ...you, player: true });
    if (this.player.said && this.player.driving) {
      const [bw, , bl] = VEHICLE_DIMS.sedan;
      blockers.push({ ...you, yaw: this.player.yaw, v: this.player.speed, length: bl, width: bw, kind: "your car" });
    }
    for (const { pos, e } of this.people) if (!pos.down && Math.abs(pos.x - focus.x) < SIM_M && Math.abs(pos.z - focus.z) < SIM_M) obstacles.push(pos.moving || !c.kerbside?.onRoad ? { id: e.p.id, x: pos.x, z: pos.z } : { id: e.p.id, x: pos.x, z: pos.z, road: Boolean(c.kerbside.onRoad(pos.x, pos.z)) });
    for (const b of this.buses) {
      if (Math.abs(b.x - focus.x) > SIM_M || Math.abs(b.z - focus.z) > SIM_M) continue;
      const [bw, , bl] = VEHICLE_DIMS.bus;
      blockers.push({ x: b.x, z: b.z, yaw: b.yaw, v: b.dwelling ? 0 : b.speed || 0, length: bl, width: bw, kind: b.dwelling ? "a bus at its stop" : "a bus" });
    }
    // (The police, an ambulance, a tow truck, a wreck, someone lying hurt: in the street as anything is.)
    for (const b of this.play?.inStreet() || []) if (Math.abs(b.x - focus.x) <= SIM_M && Math.abs(b.z - focus.z) <= SIM_M) blockers.push(b);
    if (sim.length) {
      const step = D.step(Math.min(dt || 0.1, 0.1), tsec, sim, obstacles, blockers);
      if (this.play && step.hits?.length) this.hits.push(...step.hits);
      // (No room for it in the street yet: still where it stood, at its kerb or in its stall.)
      const put = new Set(step.cars.map((r0) => r0.id));
      for (const [id, { base }] of legOf) if (!put.has(id)) { const q = this.lastCarAt.get(id); if (q && tt.ms - q.ms < 2000 && !(q.v > 0.2)) out.push(parkedAt(base, q)); }
      for (const r0 of step.cars) {
        const { base } = legOf.get(r0.id), route = r0.route || legOf.get(r0.id).route;
        if (r0.arrived) { out.push(this.settleIn(parkedAt(base, route.endSpot || alongRoute(route, route.length, PARK_LANE)), tt.ms, dt)); continue; }
        const side = D.stateOf(r0.id)?.side || DRIVE_LANE;
        let pos = this.easeToSpots(route, r0.d, alongRoute(route, r0.d, side), { steered: r0.pulledOut });
        // (In its stall and backing out of it, as the rules have it (view.mjs): it was in the lane already, in whoever came up it.)
        const looking = r0.pull?.phase === "look", back = (looking || r0.pull?.phase === "back") && route.startSpot?.back, going = back && !looking && r0.pull.u < 1;
        if (back) pos = { ...pos, ...alongBackOut(back, looking ? 0 : r0.pull.u) };
        Object.assign(base, pos, { moving: Math.abs(r0.v) > 0.2 || Boolean(going), speed: going ? PULL.back_speed : Math.abs(r0.v), held: r0.held || 0, braking: Boolean(r0.braking), signal: r0.signal || 0, reversing: Boolean(r0.reversing || (going && !r0.pull.in)),
          sim: !r0.jump && !back, inStall: Boolean(back), simX: pos.x, simZ: pos.z, ends: Math.min(r0.d, route.length - r0.d), routeRef: route, routeD: r0.d, routeSide: side });
        out.push(base);
      }
    }
    return out;
  }

  //: The streets' blocks: each run of street pieces from one junction (or end) to the next, both
  //: ways, under one id (view.mjs blocksOf).
  blocksOf() {
    if (this.blocks) return this.blocks;
    const S = this.streets, out = { of: new Map(), dir: new Map(), blocks: [] };
    const nb = (a) => { const s0 = new Set(); for (const e of S.edges[a]) if (e.drive || S.edges[e.to]?.some((x) => x.to === a && x.drive)) s0.add(e.to); return s0; };
    const deg = new Map(), degOf = (a) => { let d = deg.get(a); if (d === undefined) deg.set(a, d = nb(a).size); return d; };
    for (let a = 0; a < S.nodes.length; a += 1) {
      if (degOf(a) === 2 || degOf(a) === 0) continue;
      for (const b0 of nb(a)) {
        if (out.of.has(`${a}>${b0}`) || out.of.has(`${b0}>${a}`)) continue;
        const id = out.blocks.length, keys = [];
        let prev = a, cur = b0, lanes = 0, guard = 0;
        for (;;) {
          const e = S.edges[prev].find((x) => x.to === cur), back = S.edges[cur].find((x) => x.to === prev);
          lanes = Math.max(lanes, (e || back).lanes || 0);
          keys.push(`${prev}>${cur}`, `${cur}>${prev}`);
          out.dir.set(`${prev}>${cur}`, 0); out.dir.set(`${cur}>${prev}`, 1);
          if (degOf(cur) !== 2 || guard++ > 400) break;
          const next = [...nb(cur)].find((x) => x !== prev);
          if (next === undefined || next === a) break;
          prev = cur; cur = next;
        }
        for (const k of keys) out.of.set(k, id);
        out.blocks.push({ id, lanes });
      }
    }
    return (this.blocks = out);
  }
  //: The cars on each block, each way, as the drivers last stepped them (view.mjs blockLoads).
  blockLoads() {
    const D = this.drivers, out = new Map();
    if (!D?.lastLanes) return out;
    const B = this.blocksOf(), lane = new Map();
    for (const [key, list] of D.lastLanes) {
      const id = B.of.get(key);
      if (id === undefined) continue;
      const k = `${id}:${B.dir.get(key) || 0}`;
      out.set(k, (out.get(k) || 0) + list.length);
      for (const x of list) { const lk = `${k}:${x.lane ?? 0}`, n = (lane.get(lk) || 0) + 1; lane.set(lk, n); if (n > (out.get(`${k}:max`) || 0)) out.set(`${k}:max`, n); }
    }
    return out;
  }
  //: Whether a car not yet driven near you may come in on ``route`` at ``d``: not onto a block whose
  //: lanes that way already hold ``lane_block_cap`` cars each (view.mjs laneGate). One turned away
  //: keeps that leg out of sight; none is turned away within ``lane_gate_near_m`` of you.
  //: (One taken on further out than SIM_M has as much further to look: watch.mjs.)
  laneGate(route, d, key, loads, off) {
    const R = this.R, cap = R.density?.lane_block_cap;
    if (!cap || !route?.ids) return true;
    if (this.gatedLegs.has(key)) return false;
    if (off < (R.density?.lane_gate_near_m ?? 110)) return true;
    const B = this.blocksOf(), ahead = (R.density?.lane_gate_ahead_m ?? 250) + Math.max(0, off - SIM_M), first = segOf(route, d);
    let k0 = null;
    for (let i = first; i < route.pts.length - 1 && route.s[i] < d + ahead; i += 1) {
      const ek = edgeKey(route, i), id = B.of.get(ek);
      if (id === undefined) continue;
      const k = `${id}:${B.dir.get(ek) || 0}`, lanes = Math.max(1, B.blocks[id]?.lanes || 1);
      k0 ??= k;
      if ((loads.get(k) || 0) >= cap * lanes || (loads.get(`${k}:max`) || 0) >= cap) {
        if (this.gatedLegs.size > 6000) this.gatedLegs.delete(this.gatedLegs.keys().next().value);
        this.gatedLegs.set(key, true); this.gate.turned += 1;
        return false;
      }
    }
    if (k0) loads.set(k0, (loads.get(k0) || 0) + 1);
    return true;
  }

  //: A car come to its spot a few metres short of it (something stood in its way): on into it at a walk, when
  //: there is room, not there at once -- in whoever stood in it (docs/172).
  settleIn(base, ms, dt) {
    const q = this.lastCarAt.get(base.id), d = q ? Math.hypot(q.x - base.x, q.z - base.z) : 0;
    if (!q || ms - q.ms > 1000) return this.besideOthers(base);
    const set = this.setAlong.get(base.id); if (set && Math.hypot(set.x0 - base.x, set.z0 - base.z) < 0.01) { base.x = set.x; base.z = set.z; return base; }
    if (d < 0.25 || d > 9) return base;
    const k = Math.min(1, 1.8 * dt / d), turn = Math.atan2(Math.sin(base.yaw - q.yaw), Math.cos(base.yaw - q.yaw)), to = { x: q.x + (base.x - q.x) * k, z: q.z + (base.z - q.z) * k, yaw: q.yaw + turn * k, model: base.model };
    const now = { ...to, x: q.x, z: q.z, yaw: q.yaw };
    for (const o of this.vehicles) { if (o.id === base.id || Math.abs(o.x - to.x) > 9 || Math.abs(o.z - to.z) > 9) continue; const g = into(to, o, VEHICLE_DIMS); if (g > 0.05 && g > into(now, o, VEHICLE_DIMS) - 1e-3) return Object.assign(base, { x: q.x, z: q.z, yaw: q.yaw }); }
    return Object.assign(base, { x: to.x, z: to.z, yaw: to.yaw, moving: true, speed: 1.8 });
  }

  //: Whether you could see what becomes of a car stood in a knot (asked of those alone): far down the street, or behind
  //: a building. The rules untie such a one at once; every car was "seen", and two stood in each other's way for good.
  unseen(id, st, f) {
    if (!(st?.blocked > 0.5)) return false;
    const q = this.lastCarAt.get(id); if (!q) return false;
    const d = Math.hypot(q.x - f.x, q.z - f.z); return d > 150 || (d > 35 && Boolean(this.play?.sight(f.x, f.z, q.x, q.z)));
  }

  //: A parked car as it comes into sight: where its day has it, or where another stands there already (two cars of one
  //: home at a corner), along its kerb as far as it takes. Never moved once seen (docs/172).
  besideOthers(base) {
    const A = outline(base, VEHICLE_DIMS), near = []; this.setAlong.delete(base.id);
    for (const o of [...this.parkedNow, ...this.vehicles]) if (o.id !== base.id && o.parked && Math.abs(o.x - base.x) < 18 && Math.abs(o.z - base.z) < 18) near.push(outline(o, VEHICLE_DIMS));
    const meets = (a) => near.some((b) => intoBoxes(a, b) > 0.1);
    // (Not one nose in at a stall off a lane: along its own heading that is out into the lane, and the street stood behind it.)
    if (!base.noseIn && meets(A)) for (let k = 1; k <= 32; k += 1) for (const sg of [-1, 1]) {
      const a = { ...A, x: A.x + A.fx * sg * k * 0.25, z: A.z + A.fz * sg * k * 0.25 };
      if (meets(a) || this.city.footprintAt(a.x, a.z)) continue;
      this.setAlong.set(base.id, { x0: base.x, z0: base.z, x: a.x, z: a.z }); base.x = a.x; base.z = a.z; this.parkedNow.push(base); return base;
    }
    this.parkedNow.push(base); return base;
  }

  //: A car's way eased in from its kerb spot and out to the next (view.mjs easeToSpots).
  easeToSpots(route, d, pos, { steered = false } = {}) {
    const start = route.startSpot && !route.startSpot.lot && !steered ? route.startSpot : null, E0 = EASE_M;
    const k0 = start && d < E0 ? 1 - d / E0 : 0, k1 = route.endSpot && route.length - d < EASE_M ? 1 - (route.length - d) / EASE_M : 0;
    const S = k1 > k0 ? route.endSpot : start, k = Math.max(k0, k1);
    if (!S || k <= 0) return pos;
    const e = k * k * (3 - 2 * k), E = k1 > k0 ? EASE_M : E0;
    const de = (k1 > k0 ? 1 : -1) * 6 * k * (1 - k) / E, Lx = S.x - pos.x, Lz = S.z - pos.z;
    const ux = -Math.sin(pos.yaw ?? 0), uz = -Math.cos(pos.yaw ?? 0), hx = ux + Lx * de, hz = uz + Lz * de;
    return { ...pos, x: pos.x + Lx * e, z: pos.z + Lz * e, yaw: Math.atan2(-hx, -hz) };
  }

  //: The buses behind whatever is in their lane and at red lights: late, never slowed by the timetable (view.mjs holdBuses).
  holdBuses(dt, tsec) {
    const others = [];
    for (const v of this.vehicles) if (!v.parked && v.model !== "bike") others.push({ id: v.id, x: v.x, z: v.z, length: (VEHICLE_DIMS[v.model] || VEHICLE_DIMS.sedan)[2] });
    if (this.player.said && this.player.driving) others.push({ id: "!you", x: this.player.x, z: this.player.z, length: VEHICLE_DIMS.sedan[2] });
    // (You on foot in the road: a bus stops for you as a car does.)
    if (this.player.said && !this.player.driving && this.city.kerbside?.onRoad?.(this.player.x, this.player.z) !== false) others.push({ id: "!you", ...(({ x, z }) => ({ x, z }))(this.playerAt(this.lastMs)), length: 0.8 });
    for (const b of this.buses) others.push({ id: b.id, x: b.x, z: b.z, length: VEHICLE_DIMS.bus[2] });
    // Its whole body along the way it will really go, in the next seconds: in to a stop, out from one and round a corner a
    // bus is not in the lane ahead of its nose, and it went through whoever stood there (docs/172).
    const was = this.wasAt || new Map(), now = new Map(), body = [...this.vehicles, ...(this.play?.units || []), ...this.buses.map((b) => ({ ...b, model: "bus", speed: b.dwelling ? 0 : b.speed || 0 }))].filter((v) => v.model !== "bike" && !v.hidden && !this.play?.elsewhere(v.id)).map((v) => { const o = outline(v, VEHICLE_DIMS), sp = v.speed || 0; o.id = v.id; o.v = sp; o.parked = v.parked;
      // (The way it is really going, not the way it points: one coming over from the lane beside, where two are made one, went into the bus's side.)
      const q = was.get(v.id), mx = q ? (v.x - q.x) / dt : NaN, mz = (v.z - q?.z) / dt, real = dt > 0.02 && Math.hypot(mx - o.fx * sp, mz - o.fz * sp) < 3; o.vx = real ? mx : o.fx * sp; o.vz = real ? mz : o.fz * sp; now.set(v.id, { x: v.x, z: v.z }); return o; });
    this.wasAt = now;
    if (this.player.said && this.player.driving) { const o = outline({ ...this.player, model: "sedan" }, VEHICLE_DIMS); Object.assign(o, { id: "!you", v: 0, vx: 0, vz: 0 }); body.push(o); }
    const near = { x: this.player.x, z: this.player.z, r: LIMITS.reach_m + 60 }, then = []; for (let k = 1; k <= BUS_AHEAD.steps; k += 1) then.push(new Map(busesAt(this.lines, this.lastMs + k * BUS_AHEAD.every_ms, this.busLag, near).map((q) => [q.id, q])));
    const sweep = (b) => {
      const A0 = outline({ ...b, model: "bus" }, VEHICLE_DIMS); let gone = 0, was = b, meet = Infinity;
      for (let k = 0; k < then.length; k += 1) {
        const q = then[k].get(b.id); if (!q) return Infinity; const from = was, step = Math.hypot(q.x - was.x, q.z - was.z); gone += step; was = q; if (gone < 0.05) continue;
        const A = outline({ ...q, model: "bus" }, VEHICLE_DIMS), t = (k + 1) * BUS_AHEAD.every_ms / 1000;
        for (const o of body) {
          if (o.id === b.id || this.knots.lets(b.id, o.id) || Math.abs(o.x - A0.x) > 60 || Math.abs(o.z - A0.z) > 60) continue;
          const O = o.v > 0.5 ? { ...o, x: o.x + o.vx * t, z: o.z + o.vz * t } : o, room = o.parked ? -0.3 : 0.25, now = Math.max(0, intoBoxes(A0, o, room)) + 1e-3;
          // (Behind its nose and no deeper than now: it draws away from it.)
          if (!(intoBoxes(A, O, room) > now)) continue;
          // (Where on this stretch they meet: by the stretch alone it was let on into what stood a hand's width off.)
          let lo = 0, hi = 1; const turn = Math.atan2(Math.sin(q.yaw - from.yaw), Math.cos(q.yaw - from.yaw));
          for (let i = 0; i < 6; i += 1) { const m = (lo + hi) / 2; if (intoBoxes(outline({ model: "bus", x: from.x + (q.x - from.x) * m, z: from.z + (q.z - from.z) * m, yaw: from.yaw + turn * m }, VEHICLE_DIMS), O, room) > now) hi = m; else lo = m; }
          // (A parked car it has waited at for half a minute will not move for it: past it as it can.)
          if (!(o.parked && this.busMem.get(b.id)?.free > 0)) { const m = gone - step * (1 - lo); if (m < meet) { meet = m; b.heldFor = o.id; } }
        }
        if (meet < Infinity) return Math.max(0, meet - BUS_AHEAD.short_m);
      }
      return Infinity;
    };
    for (const b of this.buses) {
      if (b.dwelling) continue;
      b.heldFor = null; const way = wayAhead(b, VEHICLE_DIMS.bus[2], this.knots.on.has(b.id) ? others.filter((o) => !this.knots.lets(b.id, o.id)) : others, this.signalsNear(b, tsec), b.id), clear = sweep(b);
      { const c = b.heldFor && this.vehicles.find((v) => v.id === b.heldFor && !v.parked); this.knots.step(dt, tsec, { id: b.id, x: b.x, z: b.z, yaw: b.yaw, speed: this.busMem.get(b.id)?.v ?? 9 }, c ? driven(c) : null, this.knots.on.get(b.id)?.asked ? this.vehicles.filter((v) => !v.parked && v.model !== "bike" && Math.abs(v.x - b.x) < 60 && Math.abs(v.z - b.z) < 60).map(driven) : c ? [driven(c)] : []); }
      // (Let on after its half minute it goes closer than it would, never through anyone: ``most``.)
      const most = clear < 0.6 ? 0 : paceFor(clear + SERVICE.stand_m, b.speed || 0);
      if (clear + SERVICE.stand_m < way.gap) { way.gap = clear + SERVICE.stand_m; way.why = "the car ahead"; }
      let pace = Math.min(most, paceFor(way.gap, b.speed || 0)); const mem = this.busMem.get(b.id) || this.busMem.set(b.id, {}).get(b.id);
      if (pace < (b.speed || 0) - 0.05 && letOn(mem, pace < 0.3, dt, /light/.test(way.why || ""))) pace = most;
      if (pace < (b.speed || 0) - 0.05) {
        this.busLag.set(b.id, (this.busLag.get(b.id) || 0) + lagFor(pace, b.speed, dt));
        b.heldBy = way.why; b.speed = Math.min(b.speed || 0, pace); mem.v = b.speed;   // (as it goes, not as its timetable has it)
        continue;
      }
      mem.v = b.speed || 0; const lag = this.busLag.get(b.id);
      if (lag) { const left = lag - dt * 0.25; if (left > 0) this.busLag.set(b.id, left); else this.busLag.delete(b.id); }
    }
  }
  signalsNear(at, tsec) {
    const s = this.streets;
    if (!this.signalNodes) { this.signalNodes = []; for (let i = 0; i < s.nodes.length; i += 1) if (junctionAt(s, i) === "signal") this.signalNodes.push(i); }
    const out = [];
    for (const i of this.signalNodes) {
      const n = s.nodes[i];
      if (Math.abs(n.x - at.x) > SERVICE.look_m + 20 || Math.abs(n.z - at.z) > SERVICE.look_m + 20) continue;
      out.push({ x: n.x, z: n.z, line: TRAFFIC.stop_line_m, light: (bearing) => signalAt(s, i, bearing, tsec) });
    }
    return out;
  }

  //: The traffic lights near the player: each signalled junction and what it shows to a driver on each
  //: of LIGHT_WAYS bearings (r, a or g; the first heading +z, on towards +x), which is how the page
  //: lights each head by its own approach (view.mjs lightSignals).
  lightsNear(tsec) {
    const s = this.streets, P = this.player, out = [];
    if (!this.signalNodes) this.signalsNear(P, tsec);
    for (const i of this.signalNodes) {
      const n = s.nodes[i];
      if (Math.abs(n.x - P.x) > LIGHTS_M || Math.abs(n.z - P.z) > LIGHTS_M) continue;
      let ways = "";
      for (let k = 0; k < LIGHT_WAYS; k += 1) ways += (signalAt(s, i, (k / LIGHT_WAYS) * Math.PI * 2, tsec) || "r")[0];
      out.push({ x: round(n.x), z: round(n.z), ways });
    }
    return out;
  }

  //: The game's clock as the HUD shows it.
  clockAt(ms, tt = this.fleetAt(ms)) {
    const phase = this.CLOCK.phase(ms);
    return { real_ms: ms, game_ms: Math.round(tt.gameMs), label: tt.label, hour: round(tt.gameMinute / 60, 1000), day: tt.day, weekday: tt.weekday,
      night: phase >= 1, rate: round(this.CLOCK.rate(ms), 100), day_minutes: this.CLOCK.dayReal / 60000, night_minutes: this.CLOCK.nightReal / 60000, shift_s: this.R.clock?.shift_s || 0 };       // (shift_s: for Unreal's sky, which has a clock of its own)
  }

  //: What is told of wherever it stands: your own cars and what you left, the van you work with, wrecks, whoever comes with a siren.
  yours() {
    const P = this.play, ids = new Set(); if (!P) return ids;
    for (const v of P.cars.street()) ids.add(v.id);
    for (const v of P.bikes?.mine?.() || []) ids.add(v.id);
    for (const v of P.race?.cars() || []) ids.add(v.id);
    for (const v of P.shownVehicles) if (v.wrecked || v.siren) ids.add(v.id);
    if (P.crime?.work.van) ids.add(P.crime.work.van.id);
    return ids;
  }

  //: What a crash or a shot has left on it, by number (car-crashes.mjs), and how much it smokes; nothing for one as new.
  hurt(id) { const C = this.play?.crashes, dmg = C?.dmg(id); if (!dmg) return null; const smoke = C.smoke(id); return { dmg, ...(smoke ? { smoke } : {}) }; }

  //: What Unreal draws: the nearest people and vehicles, in the page's metres (x east, z south;
  //: ``y`` null: Unreal traces the ground), each with what it needs to pick its mesh and animation.
  snapshot(ms = this.lastMs ?? this.now(), tt = this.fleetAt(ms)) {
    const P = this.player, d2 = (q) => (q.x - P.x) ** 2 + (q.z - P.z) ** 2;
    const clock = this.clockAt(ms, tt), night = clock.night;
    const shown = this.play ? this.play.shownPeople.map((q) => ({ e: q.e || { p: q.person }, pos: q })) : this.people;
    const people = shown.map(({ e, pos }) => {
      const p = e.p, bag = pos.extra || pos.down ? null : bagCarried(this.R, this.city, p, tt), moving = Boolean(pos.moving), act = this.play ? actOf(pos, moving) : null, mouth = this.play?.bar.mouthOf(pos.id);
      // (A guest at a table: the captured move has the hips behind the feet's point, so forward by that, as AKerbsideWalker::SitAt does.)
      // (In court too, up as well as down: they stand before their chair, not in it.)
      const feet = feetOf(pos, (act === "Sit" && pos.activity === "at a table") || pos.chair);
      // (What they sit on, for the captured way of sitting to fit it: only the court has people who sit, 1 January 2027.)
      const on = pos.chair ? courtSeat(pos.id) : null;
      return { id: pos.extra ? pos.id : p.id, ...(on ? { seat_h: on.h, seat: on.kind } : {}), x: round(feet.x), y: Number.isFinite(pos.at_y) ? round(pos.at_y) : null, ...(act ? { act } : {}), ...(bag !== null ? { bag: round(bag) } : {}), ...(pos.lift ? { lift: round(pos.lift) } : {}), ...(Number.isFinite(mouth) && mouth > 0.02 ? { mouth: round(mouth) } : {}), z: round(feet.z), yaw: round(wrapYaw(pos.yaw || 0), 1000),
        speed: moving ? round(pos.speed ?? pos.walk?.pace ?? p.pace ?? 1.3) : 0, moving, kind: pos.down ? "down" : pos.gesture?.kind === "sit" ? "sit" : moving ? "walk" : "stand",
        turn: round(pos.turning || 0, 100), activity: pos.activity || null, look: { seed: hash32(p.id, "look") % 1000, sex: p.sex || null, age: p.age ?? null, height: round(p.height ?? 1.72), clothes: p.uniform || null },
        role: p.visitor ? (p.kind || "visitor") : p.role || null };
    }).sort((a, b) => d2(a) - d2(b) || (a.id < b.id ? -1 : 1)).slice(0, LIMITS.people);
    const vehicles = [];
    for (const v of this.play ? this.play.shownVehicles : this.vehicles) {
      // (A bicycle is never seen riding itself: its rider is not among the people Unreal can draw yet
      // -- no body of theirs sits -- so one being ridden is not drawn, and one stood at a rack is.)
      if (v.model === "bike" && !v.parked) continue;
      const body = v.model === "bike" ? { source: "fleet", id: "bike", kind: "bike" } : bodyOf(v.model, v.shade);
      const moving = Boolean(v.moving);
      vehicles.push({ id: v.id, x: round(v.x), y: null, z: round(v.z), yaw: round(wrapYaw(v.yaw || 0), 1000), speed: round(v.speed || 0), moving, parked: Boolean(v.parked),
        kind: v.model, model: body.id, car: v.model === "bike" ? null : carId(v.model, v.shade), ...this.hurt(v.id), paint: paintHex(v.model, v.shade), plate: v.plate,
        lights: { head: night && !v.parked, brake: Boolean(v.braking) || (moving && (v.speed || 0) < 0.5), signal: v.signal || 0, reverse: Boolean(v.reversing), ...(v.siren ? { siren: true } : {}) } });
    }
    for (const b of this.buses) {
      vehicles.push({ id: b.id, x: round(b.x), y: null, z: round(b.z), yaw: round(wrapYaw(b.yaw || 0), 1000), speed: round(b.speed || 0), moving: Boolean(b.moving && (b.speed || 0) > 0.05), parked: false,
        kind: "bus", model: "bus", car: "bus.bus", ...this.hurt(b.id), paint: null, plate: null, route: b.route, sign: b.sign, stop: b.dwelling ? b.stopName : null, next: b.nextName || null,
        lights: { head: night, brake: Boolean(b.dwelling) || Boolean(b.heldBy), signal: 0, reverse: false } });
    }
    // (Half the list for either kind, the nearest first; what is yours always: told.mjs.)
    const told = tell(vehicles, P, LIMITS.vehicles, this.toldIds, this.yours()); this.toldIds = told.ids; this.toldTo = told.to;
    return { schema: "kerbside.live/1", t: ms, clock, frame: { units: "m", x: "east", z: "south", mid_lon: this.F.mid_lon, mid_lat: this.F.mid_lat },
      player: { x: round(P.x), z: round(P.z), said: P.said }, lights: this.lightsNear(ms / 1000), ...(this.play ? { play: this.playWas = this.faults ? this.faults.stage("what you are told", () => this.play.snapshot(), () => this.playWas ?? null) : this.play.snapshot() } : {}), warming: !this.warm, people, vehicles: told.list,
      counts: { people_near: this.people.length, people_far: this.tracked?.left ?? 0, vehicles_near: this.vehicles.length + this.buses.length, residents: this.roster.people.size, vehicles_known: this.roster.vehicles.size, buses: this.buses.length } };
  }
}

//: A car's paint as #rrggbb (vehicles.mjs paintOf); a cab's yellow and a patrol car's white (their
//: liveries' ground: models.mjs LIVERY); null for a model's own (the ambulance's, the bus's).
export function paintHex(model, shade) {
  if (LIVERY[model]) return LIVERY[model];
  if (["ambulance", "bus", "tow_truck"].includes(model)) return null;
  const p = paintOf(model, shade);
  return typeof p === "string" && /^#[0-9a-f]{6}$/i.test(p) ? p.toLowerCase() : null;
}
