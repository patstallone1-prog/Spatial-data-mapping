// The Maps app's ways there: on foot, by car, by bicycle and by bus, each with its line on the
// map and its time; and a taxi, with its fare and when it would come. Pure: the district's streets
// (people.mjs Streets) and bus lines (transit.mjs) are handed in, nothing is drawn here.
// Tested in tests/city_phone_routes.test.mjs.
//
// Times are the city's own: walking and cycling at rules.json phone.walk_ms / bike_ms, a car at
// each street's speed (people.mjs SPEED_MS) with phone.junction_s at every junction it crosses, a
// bus by its line's timeline (the next one to stand at the stop, the ride to the stop it lets you
// off at, the walks either side), a taxi at transit_lines.taxi_speed_ms from a few hundred metres
// off, on the meter (transit.taxi_flag and taxi_per_km).

import { SPEED_MS } from "../people.mjs";
import { arrivalsAt } from "../transit.mjs";

const PH = (R) => R.phone || {};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lengthOf = (pts) => { let m = 0; for (let i = 1; i < pts.length; i += 1) m += dist(pts[i - 1], pts[i]); return m; };

//: A streets route from (x, z) to (x, z) by ``mode`` ("walk" | "drive"), its ends joined to the
//: points asked: {pts, metres, route} or null.
//: On foot the nearest point may be a scrap of path that leads nowhere (a sidewalk piece, a
//: crossing): then from the nearest street corner instead, which every walk reaches.
export function streetRoute(streets, from, to, mode = "walk", reach = 200) {
  if (!streets) return null;
  const pick = (m) => {
    const a = streets.nearest(from.x, from.z, m, reach), b = streets.nearest(to.x, to.z, m, reach);
    if (a === null || a === undefined || b === null || b === undefined) return null;
    return a === b ? { pts: [[streets.nodes[a].x, streets.nodes[a].z]], classes: [], ids: [a], length: 0 } : streets.route(a, b, mode);
  };
  const route = pick(mode) || (mode === "walk" ? pick("kerb") : null);
  if (!route) return null;
  const pts = [[from.x, from.z], ...route.pts.map((p) => [p[0], p[1]]), [to.x, to.z]];
  return { pts, metres: lengthOf(pts), route };
}

//: How long a car takes along ``r`` (streetRoute "drive"): each piece at its street's speed, and a
//: few seconds at each junction it goes through.
export function driveSeconds(R, streets, r) {
  if (!r) return null;
  const { route, pts } = r;
  let s = 0;
  const inner = route.pts || [];
  for (let i = 1; i < inner.length; i += 1) s += dist(inner[i - 1], inner[i]) / (SPEED_MS[route.classes?.[i - 1]] || SPEED_MS.residential);
  // The bits from where you are to the street and from the street to the door, at a crawl.
  s += (dist(pts[0], pts[1]) + dist(pts[pts.length - 2], pts[pts.length - 1])) / SPEED_MS.service;
  let junctions = 0;
  for (const id of route.ids || []) if ((streets.edges[id] || []).filter((e) => e.drive).length > 2) junctions += 1;
  return s + junctions * (PH(R).junction_s ?? 6);
}

//: The bus: the best line from a stop you can walk to near ``from`` to a stop near ``to``, by when
//: you would get there. ``lines``: district.lines; ``sec``: now (s since the epoch). Returns
//: {legs: [walk, wait, ride, walk], seconds, departs, route, board, alight, pts} or null.
export function busOption(R, streets, lines, from, to, sec) {
  const walk = PH(R).walk_ms ?? 1.35, most = PH(R).bus_walk_max_m ?? 600;
  let best = null;
  for (const line of lines || []) {
    const dwells = line.timeline.map((seg, i) => ({ seg, i })).filter((x) => x.seg.kind === "dwell");
    for (const on of dwells) {
      const stopOn = line.stops[on.seg.stop];
      const w1 = Math.hypot(stopOn.x - from.x, stopOn.z - from.z) * 1.25;
      if (w1 > most) continue;
      for (const off of dwells) {
        if (off.i <= on.i && line.schedule) continue;   // a timetabled run goes one way only
        if (off.seg.stop === on.seg.stop) continue;
        const stopOff = line.stops[off.seg.stop];
        const w2 = Math.hypot(stopOff.x - to.x, stopOff.z - to.z) * 1.25;
        if (w2 > most) continue;
        // The ride: along the line's timeline from the one to the other (round the loop if the
        // line comes back the other way).
        const ride = off.i > on.i ? off.seg.t0 - on.seg.t1 : line.cycle - on.seg.t1 + off.seg.t0;
        if (!(ride > 0)) continue;
        const reachAt = sec + w1 / walk;
        const next = arrivalsAt(line, on.seg, reachAt, 1)[0];
        if (!next) continue;
        const departs = Math.max(next.at, reachAt) + (on.seg.t1 - on.seg.t0);
        const total = departs - sec + ride + w2 / walk;
        if (!best || total < best.seconds) best = { line, on, off, stopOn, stopOff, w1, w2, ride, departs, wait: Math.max(0, next.at - reachAt), total, seconds: total };
      }
    }
  }
  if (!best) return null;
  const { line, on, off } = best;
  // The bus's own way between the two stops: the legs it drives.
  const ridePts = [];
  const idx = [];
  if (off.i > on.i) for (let i = on.i; i <= off.i; i += 1) idx.push(i);
  else { for (let i = on.i; i < line.timeline.length; i += 1) idx.push(i); for (let i = 0; i <= off.i; i += 1) idx.push(i); }
  for (const i of idx) {
    const seg = line.timeline[i];
    if (seg.kind !== "drive" || !seg.leg?.pts) continue;
    for (const p of seg.leg.pts) ridePts.push([p[0], p[1]]);
  }
  const walkTo = streetRoute(streets, from, best.stopOn, "walk")?.pts || [[from.x, from.z], [best.stopOn.x, best.stopOn.z]];
  const walkFrom = streetRoute(streets, best.stopOff, to, "walk")?.pts || [[best.stopOff.x, best.stopOff.z], [to.x, to.z]];
  const legs = [
    { kind: "walk", pts: walkTo, metres: lengthOf(walkTo), seconds: lengthOf(walkTo) / walk, to: best.stopOn.name },
    { kind: "wait", seconds: best.wait, at: best.stopOn.name, route: line.route },
    { kind: "ride", pts: ridePts, route: line.route, toward: line.sign?.to || null, from: best.stopOn.name, to: best.stopOff.name, seconds: best.ride, stops: rideStops(line, idx) },
    { kind: "walk", pts: walkFrom, metres: lengthOf(walkFrom), seconds: lengthOf(walkFrom) / walk, to: null },
  ];
  return { mode: "bus", legs, seconds: legs.reduce((a, l) => a + l.seconds, 0), departs: best.departs, route: line.route, board: best.stopOn.name, alight: best.stopOff.name,
    pts: [...walkTo, ...ridePts, ...walkFrom], metres: lengthOf(walkTo) + lengthOf(ridePts) + lengthOf(walkFrom) };
}
function rideStops(line, idx) { let n = 0; for (const i of idx.slice(1, -1)) if (line.timeline[i].kind === "dwell") n += 1; return n; }

//: A taxi from where you stand to ``to``: about when it would come (from rules taxi_hail_from_m
//: away at taxi_speed_ms), the ride, and the fare on the meter (the flag and the kilometres by
//: the streets). ``r``: the drive's streetRoute.
export function taxiOption(R, r, driveS) {
  if (!r) return null;
  const TL = R.transit_lines || {}, T = R.transit || {};
  const [lo, hi] = TL.taxi_hail_from_m || [250, 600];
  const comes = (lo + hi) / 2 / (TL.taxi_speed_ms || 10) + (PH(R).taxi_pickup_s ?? 25);
  const km = r.metres / 1000;
  return { mode: "taxi", comes, seconds: comes + driveS, ride: driveS, km, fare: (T.taxi_flag || 0) + Math.round((T.taxi_per_km || 0) * km), pts: r.pts, route: r.route, metres: r.metres };
}

//: Every way there: [{mode, pts, metres, seconds, ...}] in the order the app shows them (walk,
//: bike, bus, drive, taxi), each null-free; the fastest is marked ``best``. ``car``: whether
//: you have a car to drive (the car option is shown either way, and says so).
export function routeOptions(R, streets, lines, from, to, sec, { car = false, bike = false } = {}) {
  const out = [];
  const walk = streetRoute(streets, from, to, "walk");
  if (walk) out.push({ mode: "walk", pts: walk.pts, route: walk.route, metres: walk.metres, seconds: walk.metres / (PH(R).walk_ms ?? 1.35) });
  const drive = streetRoute(streets, from, to, "drive");
  if (drive || walk) {
    const pts = (drive || walk).pts, metres = (drive || walk).metres;
    out.push({ mode: "bike", pts, route: (drive || walk).route, metres, seconds: metres / (PH(R).bike_ms ?? 4.5), own: bike });
  }
  const bus = busOption(R, streets, lines, from, to, sec);
  if (bus) out.push(bus);
  if (drive) {
    const s = driveSeconds(R, streets, drive);
    out.push({ mode: "drive", pts: drive.pts, route: drive.route, metres: drive.metres, seconds: s, own: car });
    const taxi = taxiOption(R, drive, s);
    if (taxi) out.push(taxi);
  }
  // The fastest of what you can take: your car only if you have one, your bicycle likewise.
  let best = null;
  for (const o of out) if (usable(o) && (!best || o.seconds < best.seconds)) best = o;
  if (best) best.best = true;
  return out;
}

const usable = (o) => (o.mode === "drive" || o.mode === "bike" ? o.own !== false : true);

//: "4 min", "1 h 5 min", "under a minute".
export function minutesText(seconds) {
  if (!Number.isFinite(seconds)) return "—";
  const m = Math.round(seconds / 60);
  if (m < 1) return "under a minute";
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim();
}
//: "350 m", "1.2 km".
export const metresText = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
