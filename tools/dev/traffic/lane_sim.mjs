// Lane keeping, lane changes, turns and bikes on the real City streets, in node (docs/128).
//
//   node tools/dev/traffic/lane_sim.mjs [--cars 220] [--bikes 50] [--seconds 240] [--seed s]
//        [--rules docs/city/turn-rules.json] [--hour 17.5] [--out file.json]
//
// The streets are docs/sf-corridor-3d.json's within City mode's box (docs/124), built as the page's
// view.mjs builds them (lanes from the map: the page's lanes_fit and census blocks are not here),
// every car and bike driven by fleet.mjs Drivers on a random trip through the Marina, Cow Hollow and
// Pacific Heights, 20 steps a second. What is measured (each car's body as drawn: alongRoute with
// its own side function):
// - lane keeping: the body's middle against the middle of the lane it is in, on the straight (no
//   bend within 25 m), while not changing lanes nor going round anything; and how often the body
//   is over a lane line or the middle line then;
// - lane changes: how long, how far, how fast sideways; any step of more than 0.5 m sideways in
//   one step;
// - turns: the lane each turn at a junction began from (8 to 15 m before the corner), against the
//   proper one (right: the kerb lane; left: the leftmost; or a lane the map marks for it), and the
//   lane it ends in (12 to 20 m after);
// - bikes: where they ride, and whether they come into the traffic lane.
import { readFileSync, writeFileSync } from "node:fs";

import { Drivers, TRAFFIC, segOf, junctionAt } from "../../../docs/city/fleet.mjs";
import * as P from "../../../docs/city/people.mjs";
const { BIKE_LANE, LANE, Streets, alongRoute, lanePlan, laneCount, laneOffset, rng, surveyTurns } = P, turnLanesAt = P.turnLanesAt || null;

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const NCARS = Number(arg("cars", 220)), NBIKES = Number(arg("bikes", 50)), SECONDS = Number(arg("seconds", 240)), SEED = arg("seed", "lanes128");
const TRACE = arg("trace", null)?.split(",").map((v, k) => (k ? Number(v) : v)) || null;
const RULES = arg("rules", null), HOUR = Number(arg("hour", 12)), OUT = arg("out", null), DT = 0.05;
const BOX = { s: 37.7869, w: -122.4475, n: 37.8095, e: -122.4104 }, PAD = 0.002;
const MID = [(BOX.w + BOX.e) / 2, (BOX.s + BOX.n) / 2], MPLAT = 111320, MPLON = 111320 * Math.cos((MID[1] * Math.PI) / 180);
const fromLonLat = (lon, lat) => [(lon - MID[0]) * MPLON, -(lat - MID[1]) * MPLAT];

const BIKE_KIND = { lane: "lane", track: "track", shoulder: "lane", shared_lane: "shared", share_busway: "shared", opposite_lane: "lane" };
function bikeSides(way) {
  const k = (v) => BIKE_KIND[v] || null, one = way.osm_oneway === "yes" || way.osm_oneway === "-1";
  const right = k(way.cycleway_right) || k(way.cycleway_both) || k(way.cycleway);
  const left = k(way.cycleway_left) || k(way.cycleway_both) || (one ? null : k(way.cycleway));
  return right || left ? { right, left } : null;
}
const data = JSON.parse(readFileSync(new URL("../../../docs/sf-corridor-3d.json", import.meta.url)));
const inBox = (lon, lat) => lat > BOX.s - PAD && lat < BOX.n + PAD && lon > BOX.w - PAD && lon < BOX.e + PAD;
const ways = [];
for (const way of data.ways) {
  if (way.kind !== "street" || way.tunnel_kind === "underground" || !Array.isArray(way.points) || way.points.length < 2) continue;
  if (!way.points.some(([lon, lat]) => inBox(lon, lat))) continue;
  // (The page's lanes_fit, module 06 settleParkingLanes: the tagged lanes, less a pair -- or one,
  // one way -- while what is left beside the parking is under LANE_FIT_MIN_M a lane.)
  const tags = Number(way.lanes) || 0, oneway = way.osm_oneway === "yes" || way.osm_oneway === "-1";
  let fit = tags;
  if (tags > 1) { const room = (way.road_m || tags * 3.4) - (way.parking_sides || []).length * 2.44; while (fit > (oneway ? 1 : 2) && room / fit < 2.9) fit -= oneway ? 1 : 2; }
  ways.push({ kind: "street", pts: way.points.map(([lon, lat]) => fromLonLat(lon, lat)), lanes: (fit !== tags ? Math.max(1, fit) : 0) || way.lanes || 2, name: way.name || null,
    oneway: way.osm_oneway === "yes" ? 1 : way.osm_oneway === "-1" ? -1 : 0, road_m: way.road_m, service: way.service, busway: way.busway, id: way.osm_id,
    parking_sides: way.parking_sides, bike: bikeSides(way), lane_blocks: null, halves: null,
    turn: way.turn || null, turn_fwd: way.turn_fwd || null, turn_back: way.turn_back || null });
}
const t0 = performance.now();
const S = new Streets(ways);
let rulesInfo = null;
if (RULES) {
  const rules = JSON.parse(readFileSync(RULES, "utf8"));
  rulesInfo = S.applyTurnRules(rules, fromLonLat);
  S.setRuleClock({ day: 2, hour: HOUR });
}
while (!surveyTurns(S, { ms: 1e9 }).done);
const built = { ways: ways.length, nodes: S.nodes.length, junctions: S.junctions().count, ms: Math.round(performance.now() - t0), banned_by_survey: S.turnBan?.size || 0, rules: rulesInfo };

// Trips: both ends in the Marina / Cow Hollow core (where the City is played), 350 m to 1.6 km.
const r = rng(SEED);
const core = { x0: fromLonLat(-122.4475, 0)[0], x1: fromLonLat(-122.4250, 0)[0], z0: fromLonLat(0, 37.8060)[1], z1: fromLonLat(0, 37.7930)[1] };
const pick = (mode) => S.nearest(core.x0 + r() * (core.x1 - core.x0), core.z0 + r() * (core.z1 - core.z0), "drive", 80);
const trips = [];
for (let k = 0; trips.length < NCARS + NBIKES && k < 20000; k += 1) {
  const bike = trips.length >= NCARS, a = pick(), b = pick();
  if (a === null || b === null || a === b) continue;
  const route = S.route(a, b, bike ? "bike" : "drive");
  if (!route || route.length < 350 || route.length > 1600) continue;
  if (bike) route.bike = true;
  const n = trips.length, start = (r() * SECONDS * 0.6), pace = bike ? 4.8 : 10, dur = route.length / pace, d0 = 6;
  trips.push({ id: `${bike ? "b" : "c"}${String(n).padStart(3, "0")}`, key: `${n}:1`, route, t0: start, bike,
    sched: (ts) => (ts < start ? 0 : d0 + Math.max(0, Math.min(1, (ts - start) / dur)) * (route.length - d0)),
    unsched: (d) => start + ((d - d0) / (route.length - d0)) * dur, limit: bike ? 5.5 : 11.2, cruise: bike ? 4.8 : 11.2,
    length: bike ? 1.8 : 4.6, width: bike ? 0.65 : 1.85 });
}

// (--kinds: the vertices of the trips' routes a lane taper is weighed at -- people.mjs taperKinds -- and stop.)
if (process.argv.includes("--kinds")) {
  const k = [0, 0, 0], steps = [];
  for (const c of trips) {
    const tk = P.taperKinds(c.route), R = c.route;
    for (let v = 1; v < tk.length - 1; v += 1) {
      k[tk[v]] += 1;
      if (tk[v] === 2) { let m = 0; for (let j = 0; j < laneCount(R, v - 1); j += 1) m = Math.max(m, Math.abs(laneOffset(R.halves[v], R.classes[v], R.parks[v], v, R, P.laneInto(R, v, j)) - laneOffset(R.halves[v - 1], R.classes[v - 1], R.parks[v - 1], v - 1, R, j))); steps.push(m); }
    }
  }
  const sorted = steps.sort((a, b) => a - b), at = (p) => +sorted[Math.floor(p * (sorted.length - 1))].toFixed(3);
  console.log(JSON.stringify({ bend: k[0], same: k[1], changes: k[2], lane_step: { p25: at(0.25), p50: at(0.5), p75: at(0.75), p95: at(0.95), under_2cm: sorted.filter((x) => x < 0.02).length, under_5cm: sorted.filter((x) => x < 0.05).length } }));
  process.exit(0);
}
// ---- measuring -------------------------------------------------------------------------------
const q = (xs, p) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); return +a[Math.min(a.length - 1, Math.floor(p * a.length))].toFixed(3); };
const summary = (xs) => ({ n: xs.length, median: q(xs, 0.5), p95: q(xs, 0.95), worst: xs.length ? +xs.reduce((a, b) => (b > a ? b : a), -Infinity).toFixed(3) : null });
const outEx = [], overWhy = {}, keep = { car: [], bike: [] }, overLine = { car: 0, bike: 0 }, inLane = { car: 0, bike: 0 }, overMiddle = { car: 0, bike: 0 };
const changes = [], jumps = { change: 0, dodge: 0, corner: 0, other: 0, put_on: 0 }, jumpEx = [];
const turns = { made: 0, right: 0, left: 0, wrong_from: 0, changing_at: 0, wrong_out: 0, marked: 0, marked_wrong: 0 }, turnEx = [];
const bikeAt = { from_kerb: [], in_traffic_lane: 0, samples: 0 };
const segBend = (route, v) => {
  const p = route.pts; if (v <= 0 || v >= p.length - 1) return 0;
  const ax = p[v][0] - p[v - 1][0], az = p[v][1] - p[v - 1][1], bx = p[v + 1][0] - p[v][0], bz = p[v + 1][1] - p[v][1];
  return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) * 180 / Math.PI;
};
const nearBend = (route, d, m = 25) => {
  const s = route.s; let i = segOf(route, d);
  for (let v = i; v >= 1 && d - s[v] < m; v -= 1) if (segBend(route, v) > 8) return true;
  for (let v = i + 1; v < s.length - 1 && s[v] - d < m; v += 1) if (segBend(route, v) > 8) return true;
  return false;
};
const latOf = (route, i, p) => { const [ax, az] = route.pts[i], [bx, bz] = route.pts[i + 1], L = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / L, dz = (bz - az) / L; return (p.x - ax) * -dz + (p.z - az) * dx; };
const mem = new Map();
const D = new Drivers(S, { ...TRAFFIC });
let steps = 0;
const tStart = performance.now(), cpu0 = process.cpuUsage();
for (let t = 0; t < SECONDS; t += DT) {
  const active = trips.filter((c) => t >= c.t0);
  const res = D.step(DT, t, active, []);
  steps += 1;
  for (const x of res.cars) {
    if (x.arrived || x.hit) continue;
    const c = trips.find((y) => y.id === x.id) || null;
    if (!c) continue;
    const st = D.stateOf(x.id), route = st.route || c.route, kind = c.bike ? "bike" : "car";
    const p = alongRoute(route, x.d, st.side), i = segOf(route, x.d);
    const half = route.halves?.[i] ?? 3, cls = route.classes?.[i], park = route.parks?.[i] ?? null;
    const n = laneCount(route, i), lane = Math.min(st.laneOn ? st.laneOn(i) : st.lane, n - 1);
    const m = mem.get(x.id) || { d: x.d, x: p.x, z: p.z, yaw: p.yaw, route, ch: null, appr: null, out: null, lastV: -1 };
    const lat = latOf(route, i, p);
    if (TRACE && x.id === TRACE[0] && Math.abs(t - TRACE[1]) < DT / 2 && TRACE[3]) {
      const v = i + 1, sv = route.s[v];
      for (let dd = sv - 4; dd <= sv + 4; dd += 0.5) { const q = alongRoute(route, dd, st.side); console.error("probe", dd.toFixed(2), q.x.toFixed(2), q.z.toFixed(2), (q.yaw * 57.3).toFixed(0)); }
      console.error("pts", JSON.stringify(route.pts.slice(v - 2, v + 3)), JSON.stringify(route.s.slice(v - 2, v + 3)), "halves", JSON.stringify(route.halves.slice(v - 2, v + 2)), "side", [v - 1, v].map((k) => st.side(route.halves[k], route.classes[k], route.parks[k], k, route).toFixed(2)), "plan", P.planTurn(route, v, st.side(route.halves[v - 1], route.classes[v - 1], route.parks[v - 1], v - 1, route), st.side(route.halves[v], route.classes[v], route.parks[v], v, route), 4.6, 1.85));
    }
    if (TRACE && x.id === TRACE[0] && t >= TRACE[1] && t <= TRACE[2]) console.error(JSON.stringify({ t: +t.toFixed(2), d: +x.d.toFixed(2), i, n, lane: st.lane, from: st.from, lt: +st.lt.toFixed(3), lat: +lat.toFixed(2), v: +st.v.toFixed(2), x: +p.x.toFixed(2), z: +p.z.toFixed(2), seg: st.seg, pl: st.prevLane, pf: st.prevFrom, ps: st.prevSeg, sr: st.segRoute === route, cl: st.changeLen, s_i: +route.s[i].toFixed(1), s_i1: +route.s[i + 1].toFixed(1), bend: +segBend(route, i + 1).toFixed(0) }));
    // Steps sideways (the body's middle, across its heading), one step to the next.
    if (m.route === route && t - c.t0 > 1) {
      const fx = -Math.sin(m.yaw), fz = -Math.cos(m.yaw), dx = p.x - m.x, dz = p.z - m.z;
      const side = Math.abs(dx * -fz + dz * fx), fwd = dx * fx + dz * fz;
      if (Math.abs(x.d - m.d) > st.v * DT + 1.2) jumps.put_on += 1;
      else if (side > 0.5) {
        const why = st.lt < 1 ? "change" : Math.abs(st.dodge || 0) > 0.02 ? "dodge" : nearBend(route, x.d, 15) ? "corner" : "other";
        jumps[why] += 1; if (jumpEx.length < 12) jumpEx.push({ id: x.id, t: +t.toFixed(2), why, side: +side.toFixed(2), fwd: +fwd.toFixed(2), d: +x.d.toFixed(1) });
      }
    }
    if (!c.bike) {
      // Lane keeping on the straight.
      if (st.lt >= 1 && Math.abs(st.dodge || 0) < 0.02 && !nearBend(route, x.d) && st.v > 0.5) {
        const o = laneOffset(half, cls, park, i, route, lane), dev = Math.abs(lat - o);
        keep.car.push(dev); inLane.car += 1;
        const w = (c.width || 1.85) / 2, oneway = route.owLanes ? route.owLanes[i] : route.oneways?.[i];
        const leftB = lane < n - 1 ? (o + laneOffset(half, cls, park, i, route, lane + 1)) / 2 : oneway ? -Infinity : 0;
        const rightB = lane > 0 ? (o + laneOffset(half, cls, park, i, route, lane - 1)) / 2 : Infinity;
        if (lat - w < leftB - 0.05 || lat + w > rightB + 0.05) {
          overLine.car += 1;
          const spacing = Math.min(lane < n - 1 ? Math.abs(o - laneOffset(half, cls, park, i, route, lane + 1)) : Infinity, lane > 0 ? Math.abs(o - laneOffset(half, cls, park, i, route, lane - 1)) : Infinity);
          const why = spacing < 0.05 ? "lanes_on_top" : spacing < 2 * w + 0.1 ? "lanes_narrower_than_car" : Math.abs(lat - o) > 0.3 ? "off_its_lane" : "at_middle_line";
          overWhy[why] = (overWhy[why] || 0) + 1;
        }
        if (!oneway && lat - w < -0.05) overMiddle.car += 1;
      }
      // Lane changes.
      if (st.lt < 1 && !m.ch) m.ch = { t, d: x.d, from: st.from, to: st.lane, lat, maxV: 0, i, lastLat: lat, lastI: i, startedInBox: false, solid: false };
      if (m.ch) {
        if (i === m.ch.lastI && t - m.ch.t > 0 && !nearBend(route, x.d, 15)) m.ch.maxV = Math.max(m.ch.maxV, Math.abs(lat - m.ch.lastLat) / DT);
        m.ch.lastLat = lat; m.ch.lastI = i;
        if (st.lt >= 1) {
          const ch = m.ch; m.ch = null;
          changes.push({ s: +(t - ch.t).toFixed(2), m: +(x.d - ch.d).toFixed(1), across: +Math.abs(laneOffset(half, cls, park, i, route, ch.to) - laneOffset(half, cls, park, i, route, ch.from)).toFixed(2), maxSideV: +ch.maxV.toFixed(2), id: x.id, t: +ch.t.toFixed(1), v: +st.v.toFixed(1), toJunction: ch.toJ });
        }
      }
      // Turns: the lane 8-15 m before a junction's corner, and 12-20 m after it.
      const plan = lanePlan(route);
      if (plan) {
        let v = i + 1; while (v < route.s.length - 1 && !plan.turn[v]) v += 1;
        const to = route.s[v] - x.d, isJ = v < route.s.length - 1 && junctionAt(S, route.ids?.[v] ?? -1) !== null;
        if (m.ch && m.ch.toJ === undefined) m.ch.toJ = isJ ? +to.toFixed(1) : null;
        if (isJ && to > 8 && to < 15) {
          const marks = turnLanesAt ? turnLanesAt(route, v - 1, plan.turn[v] < 0 ? "left" : "right") : null;
          m.appr = { v, side: plan.turn[v], lane, n, lt: st.lt, marks, t: +t.toFixed(2), miss: st.missTurn ?? null };
        }
        if (m.appr && m.appr.v <= i && x.d - route.s[m.appr.v] > 12) {
          const A = m.appr; m.appr = null;
          turns.made += 1; turns[A.side < 0 ? "left" : "right"] += 1;
          const proper = A.marks && A.marks.length ? A.marks : [A.side < 0 ? A.n - 1 : 0];
          if (A.marks && A.marks.length) turns.marked += 1;
          if (A.lt < 1) turns.changing_at += 1;
          if (!proper.includes(A.lane)) { turns.wrong_from += 1; if (A.marks) turns.marked_wrong += 1; if (turnEx.length < 15) turnEx.push({ id: x.id, t: A.t, side: A.side < 0 ? "L" : "R", lane: A.lane, n: A.n, proper, node: route.ids?.[A.v], miss: A.miss, v: A.v }); }
          const nOut = laneCount(route, i), want = A.side < 0 ? nOut - 1 : 0;
          if (nOut > 1 && lane !== want && st.lt >= 1) { turns.wrong_out += 1; if (outEx.length < 10) outEx.push({ id: x.id, side: A.side, inLane: A.lane, nIn: A.n, lane, nOut, want, node: route.ids?.[A.v], changedSince: st.from !== st.lane || st.lt < 1 }); }
        }
      }
    } else if (!nearBend(route, x.d) && Math.abs(st.dodge || 0) < 0.02) {
      const want = BIKE_LANE(half, cls, park, i, route), dev = Math.abs(lat - want);
      keep.bike.push(dev); bikeAt.samples += 1; bikeAt.from_kerb.push(half - lat);
      // Into the traffic lane: its middle further out than the kerb lane's line less a metre.
      if (lat < LANE(half, cls, park) - 1.0) bikeAt.in_traffic_lane += 1;
    }
    m.d = x.d; m.x = p.x; m.z = p.z; m.yaw = p.yaw; m.route = route;
    mem.set(x.id, m);
  }
}
const arrived = [...D.cars.values()].filter((st) => st.done).length;
const out = {
  built, n_cars: NCARS, n_bikes: NBIKES, seconds: SECONDS, hour: HOUR, sim_ms: Math.round(performance.now() - tStart), sim_cpu_ms: Math.round(process.cpuUsage(cpu0).user / 1000), steps, arrived,
  lane_keeping: { car: summary(keep.car), bike: summary(keep.bike), over_line_share: +(overLine.car / Math.max(1, inLane.car)).toFixed(4), over_middle_share: +(overMiddle.car / Math.max(1, inLane.car)).toFixed(4), over_why: overWhy },
  lane_changes: { fast: changes.filter((c) => c.maxSideV > 2.5).slice(0, 8), n: changes.length, seconds: summary(changes.map((c) => c.s)), metres: summary(changes.map((c) => c.m)), side_speed: summary(changes.map((c) => c.maxSideV)),
    under_15m: changes.filter((c) => c.m < 15).length, within_20m_of_junction: changes.filter((c) => c.toJunction !== null && c.toJunction !== undefined && c.toJunction < 20).length },
  jumps, jump_examples: jumpEx,
  turns: { ...turns, wrong_share: +(turns.wrong_from / Math.max(1, turns.made)).toFixed(4) }, turn_examples: turnEx, out_examples: outEx,
  bikes: { samples: bikeAt.samples, from_kerb: summary(bikeAt.from_kerb), in_traffic_lane_share: +(bikeAt.in_traffic_lane / Math.max(1, bikeAt.samples)).toFixed(4) },
  tally: D.tally,
};
const text = JSON.stringify(out, null, 1);
if (OUT) writeFileSync(OUT, text);
console.log(text);
