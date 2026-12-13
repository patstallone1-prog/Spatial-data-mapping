// A queue's room (docs/120): the city's cars stand a car's room apart behind one another, by the
// drivers' own rules, whatever lets one of them on (a junction to be cleared, a queue let go); and
// the rules take each car to be where the page DRAWS it, so nothing is queued by the last pass
// alone, nose to tail (docs/city/fleet.mjs Drivers.syncTo, solid.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { Drivers, TRAFFIC, signalAt } from "../docs/city/fleet.mjs";
import { DRIVE_LANE, LANE, LANE_MIN_PARKED_M, LANE_PARKED_M, Streets, alongRoute } from "../docs/city/people.mjs";
import { SOLID, boxOf, boxesMeet, createSolid } from "../docs/city/solid.mjs";

const N = 6, STEP = 120;
function avenues() {
  const ways = [];
  for (let i = 0; i <= N; i += 1) {
    const along = Array.from({ length: N + 1 }, (_, j) => j * STEP);
    ways.push({ kind: "street", pts: along.map((v) => [i * STEP, v]), lanes: 4, oneway: 0, id: `v${i}`, highway: "primary", road_m: 16 });
    ways.push({ kind: "street", pts: along.map((v) => [v, i * STEP]), lanes: 4, oneway: 0, id: `h${i}`, highway: "primary", road_m: 16 });
  }
  return new Streets(ways);
}
const at = (S, x, z) => S.nearest(x, z, "drive");
const LEN = 4.6;
const car = (id, route, d0, v = 11) => ({ id, key: `${id}:1`, route, limit: 12, cruise: v, length: LEN, width: 1.85, sched: (ts) => Math.min(route.length, d0 + ts * v), unsched: (d) => (d - d0) / v });
// Everyone kept in the kerb lane, so they are one queue.
const oneLane = (D, ids) => { for (const id of ids) { const st = D.stateOf(id); if (st) { st.lane = st.from = 0; st.lt = 1; st.nextLook = Infinity; } } };

test("five cars at a red light stand a car's room apart, and none closes to a bumper", () => {
  const S = avenues(), D = new Drivers(S);
  const route = S.route(at(S, 360, 0), at(S, 360, 720), "drive");
  const P = D.passages(route)[0], node = route.ids[P.i0], bearing = Math.atan2(route.pts[P.i0][0] - route.pts[P.i0 - 1][0], route.pts[P.i0][1] - route.pts[P.i0 - 1][1]);
  // From the moment its light goes red: a whole red to queue in.
  let t0 = 0;
  for (let t = 0; t < TRAFFIC.signal_cycle_s; t += 0.25) if (signalAt(S, node, bearing, t) !== "red" && signalAt(S, node, bearing, t + 0.25) === "red") { t0 = t + 0.25; break; }
  const ids = ["a", "b", "c", "d", "e"], cars = ids.map((id, k) => car(id, route, 70 - k * 14));
  for (const c of cars) { const d0 = c.sched(0); c.sched = (ts) => Math.min(route.length, d0 + Math.max(0, ts - t0) * 11); c.unsched = (d) => t0 + (d - d0) / 11; }
  let least = Infinity, hits = 0, stood = null;
  for (let t = t0; t < t0 + 16; t += 0.05) {
    const res = D.step(0.05, t, cars, []);
    oneLane(D, ids);
    hits += res.hits.length;
    const ds = ids.map((id) => D.stateOf(id).d);
    for (let k = 1; k < ds.length; k += 1) least = Math.min(least, ds[k - 1] - ds[k] - LEN);
    if (signalAt(S, node, bearing, t) === "red" && ids.every((id) => D.stateOf(id).v < 0.05)) stood = ds.slice();
  }
  assert.equal(hits, 0);
  assert.ok(stood, "they came to a stand at the light");
  for (let k = 1; k < stood.length; k += 1) {
    const gap = stood[k - 1] - stood[k] - LEN;
    assert.ok(gap >= TRAFFIC.gap_m - 0.4, `stood ${gap.toFixed(2)} m behind the car ahead: a car's room, not its bumper`);
  }
  assert.ok(least >= TRAFFIC.queue_gap_m - 0.05, `never nearer than a queue's room (${least.toFixed(2)} m)`);
});

test("whatever lets a car on -- a junction to clear, a queue let go, room to make -- it stops a queue's room short of the car ahead", () => {
  const S = avenues(), D = new Drivers(S);
  const route = S.route(at(S, 0, 240), at(S, 720, 240), "drive");
  const lead = car("lead", route, 200, 0.001), tail = car("tail", route, 170, 6);
  lead.sched = () => 200; lead.unsched = () => 0;
  let least = Infinity;
  for (let t = 0; t < 40; t += 0.05) {
    D.step(0.05, t, [lead, tail], []);
    oneLane(D, ["lead", "tail"]);
    const a = D.stateOf("lead"), b = D.stateOf("tail");
    a.v = 0; a.d = 200;
    // Every override at once, every frame: let go of its queue, clearing a junction, making room.
    b.releaseQueue = t + 5; b.clearing = true; b.pushUntil = t + 5;
    least = Math.min(least, a.d - b.d - LEN);
  }
  assert.ok(least >= TRAFFIC.queue_gap_m - 0.3, `closed to ${least.toFixed(2)} m of its bumper`);
  assert.ok(TRAFFIC.queue_gap_m >= 1 && TRAFFIC.gap_m >= 2, "a queue's room is more than a step");
});

test("the rules take a car to be where it is drawn: one drawn back along its way is there", () => {
  const S = avenues(), D = new Drivers(S);
  const route = S.route(at(S, 0, 240), at(S, 720, 240), "drive");
  const c = car("c", route, 300, 10);
  D.step(0.05, 0, [c], []);
  const st = D.stateOf("c");
  assert.ok(Math.abs(st.d - 300) < 1);
  // Held 40 m back by the last pass (behind something the rules did not see): by exactly that.
  const d0 = st.d;
  const back = D.syncBack("c", 40);
  assert.ok(Math.abs(back - 40) < 1e-9 && Math.abs(st.d - (d0 - 40)) < 1e-9, `put back ${back.toFixed(1)} m`);
  assert.ok(st.v <= 0.5, "and all but stopped, as drawn");
  // Drawn 8 m short of its place some other way (its wheels, the close lock): found on its way.
  const short = alongRoute(route, st.d - 8, st.side);
  assert.ok(Math.abs(D.syncTo("c", short.x, short.z, route, 1, short.yaw) - 8) < 0.5);
  // A step's difference is nothing (a wheel's lag, a lane change under way) ...
  const near = alongRoute(route, st.d - 0.4, st.side);
  assert.equal(D.syncTo("c", near.x, near.z, route, 1, near.yaw), 0);
  // ... nor is it ever put AHEAD, nor taken to be somewhere off its way altogether,
  const ahead = alongRoute(route, st.d + 30, st.side);
  assert.equal(D.syncTo("c", ahead.x, ahead.z, route, 1, ahead.yaw), 0);
  assert.equal(D.syncTo("c", short.x + 60, short.z + 60, route, 1, short.yaw), 0);
  // ... nor found on a piece of its way that runs another way than it faces: part way round a
  // tight turn it was "found" on the leg it came in by and put back there, frame after frame --
  // a car turning on the spot at the corner (12-13).
  const was = st.d;
  assert.equal(D.syncTo("c", short.x, short.z - 3, route, 1, short.yaw + Math.PI), 0, "not onto a piece running the other way");
  assert.equal(st.d, was);
  // The page tells them after everything that draws a car has had its say.
  const view = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.match(view, /solid\.settle\(\{[\s\S]{0,900}syncDrawn\(solidCars\)/);
  assert.match(view, /held \? D\.syncBack\(v\.id, v\._held\) : D\.syncTo\(v\.id, v\.x, v\.z, v\.routeRef, 1, v\.yaw\)/);
});

test("the last pass leaves a queue's room when it holds a car back, and says what stood in its way", () => {
  const DIMS = { sedan: [1.85, 1.5, 4.6] };
  const S = createSolid();
  // (yaw pi/2 faces -x: "a" is ahead of "b", which is drawn into its back.)
  const v = [{ id: "a", model: "sedan", x: 0, z: 0, yaw: Math.PI / 2, moving: false }, { id: "b", model: "sedan", x: 4.4, z: 0, yaw: Math.PI / 2, moving: true }];
  S.settle({ people: [], vehicles: v, dims: DIMS, roadAt: () => true, wallAt: () => false });
  const gap = v[1].x - v[0].x - 4.6;
  assert.ok(gap >= SOLID.queue_m - 0.1, `held ${gap.toFixed(2)} m back: a queue's room`);
  assert.deepEqual(S.log.inWay.map((o) => o.id), ["a"], "what stood in its way is told");
  // Let go of, it is not held again from where the rules now have it.
  S.letGo("b");
  const w = [{ id: "a", model: "sedan", x: 0, z: 0, yaw: Math.PI / 2, moving: false }, { id: "b", model: "sedan", x: v[1].x, z: 0, yaw: Math.PI / 2, moving: true }];
  S.settle({ people: [], vehicles: w, dims: DIMS, roadAt: () => true, wallAt: () => false });
  assert.equal(w[1].x, v[1].x, "steady: not stepped back and forth");
  // One under way alongside another under way is never hopped back a car's length to be clear of it.
  // (``sim``: driven by the rules, on from where it was drawn; one put down on another is set clear.)
  const side = () => [{ id: "l", model: "sedan", x: 0, z: 0, yaw: Math.PI / 2, moving: true, sim: true }, { id: "r", model: "sedan", x: 1.5, z: 1.7, yaw: Math.PI / 2, moving: true, sim: true }];
  const T = createSolid();
  let cars = side();
  T.settle({ people: [], vehicles: cars, dims: DIMS, roadAt: () => true, wallAt: () => false });
  assert.ok(cars[1].x === 1.5 && cars[0].x === 0, "a brush is no hop back");
  assert.equal(T.stats().car_brush, 1);
  // ... it is held where it is by the rules instead, for as long as the other is at its nose,
  assert.deepEqual(T.log.blocked, ["r", "l"]);
  cars = side(); cars[0].x = -1;
  T.settle({ people: [], vehicles: cars, dims: DIMS, roadAt: () => true, wallAt: () => false });
  assert.deepEqual(T.log.blocked, ["r", "l"], "still held: the other is within a step of its nose");
  // ... and let go once that has gone on.
  cars = side(); cars[0].x = -12;
  T.settle({ people: [], vehicles: cars, dims: DIMS, roadAt: () => true, wallAt: () => false });
  assert.deepEqual(T.log.blocked, []);
  // A car under way is not "in the space" of a parked one whose mirror it passes.
  const p = [{ id: "p", model: "sedan", x: 0, z: 2.0, yaw: Math.PI / 2, parked: true }, { id: "m", model: "sedan", x: 0, z: 0, yaw: Math.PI / 2, moving: true }];
  assert.ok(boxesMeet(boxOf(p[0], DIMS, SOLID.car_gap_m / 2), boxOf(p[1], DIMS, SOLID.car_gap_m / 2)), "(their padded boxes do touch)");
  createSolid().settle({ people: [], vehicles: p, dims: DIMS, roadAt: () => true, wallAt: () => false });
  assert.equal(p[1].x, 0, "passed, not held back");
});

test("beside parked cars on a narrow street the lane clears their doors", () => {
  // A street 8.6 m wide: the parked car's side is 2.26 m from the middle line.
  const half = 4.31, parkedSide = half - 0.15 - 1.9;
  const lane = LANE(half, "residential", true);
  assert.ok(lane + 0.95 <= parkedSide + 1e-9, `a body in the lane (${(lane + 0.95).toFixed(2)}) clear of the parked car's side (${parkedSide.toFixed(2)})`);
  assert.ok(lane >= LANE_MIN_PARKED_M, "and still its own side of the middle line");
  // A wide street as before.
  assert.equal(LANE(6, "residential", true), 6 - LANE_PARKED_M);
  assert.equal(DRIVE_LANE(6, "residential", true), 6 - LANE_PARKED_M);
});

test("the motion record (docs/120): what the sampler counted before and after, as the write-up says", () => {
  const read = (name) => JSON.parse(readFileSync(new URL(`../docs/traffic-audits/2026-12-12-motion-${name}.json`, import.meta.url), "utf8")).sampler;
  const before = read("before"), after = read("after");
  const share = (r, k, of) => r[k] / r[of];
  // Cars: no queue of bumpers, and the shaking gone.
  assert.ok(before.cars.queue_gap_hist["under 0.5"] / before.cars.queue_pairs > 0.3, "a third and more of standing pairs under half a metre before");
  assert.ok(after.cars.queue_gap_hist["under 0.5"] / after.cars.queue_pairs < 0.05);
  assert.ok(share(before.cars, "shake_s", "car_s") > 0.1 && share(after.cars, "shake_s", "car_s") < 0.01);
  assert.ok(share(before.bikes, "shake_s", "bike_s") > 0.1 && share(after.bikes, "shake_s", "bike_s") < 0.01);
  assert.ok(before.bikes.vanish_near > 20 && after.bikes.vanish_near === 0, "a rider stays on a stopped bicycle");
  // Walkers drawn in full: on rails, and what that took away.
  const b = before.people.full, a = after.people.full;
  assert.equal(b.rail_s, 0);
  assert.ok(a.rail_s / a.moving_s > 0.9, "nearly all walking is on a way");
  for (const k of ["backward_s", "glide_s", "road_astray_s"]) assert.ok(share(a, k, "moving_s") < share(b, k, "moving_s") / 4, k);
  assert.ok(a.pivots / a.moving_s < (b.pivots / b.moving_s) / 3, "pivots");
  assert.ok(share(a, "backward_s", "moving_s") < 0.005 && share(a, "glide_s", "moving_s") < 0.005);
});

test("a queue moves off together: stood close, nobody waits for the car ahead to draw clear", () => {
  const S = avenues(), D = new Drivers(S);
  const route = S.route(at(S, 360, 0), at(S, 360, 720), "drive");
  const P = D.passages(route)[0], node = route.ids[P.i0], bearing = Math.atan2(route.pts[P.i0][0] - route.pts[P.i0 - 1][0], route.pts[P.i0][1] - route.pts[P.i0 - 1][1]);
  let t0 = 0;
  for (let t = 0; t < TRAFFIC.signal_cycle_s; t += 0.25) if (signalAt(S, node, bearing, t) !== "red" && signalAt(S, node, bearing, t + 0.25) === "red") { t0 = t + 0.25; break; }
  const ids = ["a", "b", "c", "d", "e", "f"], cars = ids.map((id, k) => car(id, route, 70 - k * 14));
  for (const c of cars) { const d0 = c.sched(0); c.sched = (ts) => Math.min(route.length, d0 + Math.max(0, ts - t0) * 11); c.unsched = (d) => t0 + (d - d0) / 11; }
  let squeezed = false, least = Infinity; const went = {};
  for (let t = t0; t < t0 + 40; t += 0.05) {
    const res = D.step(0.05, t, cars, []);
    oneLane(D, ids);
    // Once stood at the red, set 1.3 m apart (as a queue is where one crept up, or was set back).
    if (!squeezed && t > t0 + 8 && ids.every((id) => D.stateOf(id).v < 0.01)) { squeezed = true; const lead = D.stateOf("a").d; ids.forEach((id, k) => { D.stateOf(id).d = lead - k * (LEN + 1.3); }); continue; }
    if (squeezed) {
      for (const c of res.cars) if (went[c.id] === undefined && c.v > 0.5) went[c.id] = t;
      const ds = ids.map((id) => D.stateOf(id).d);
      for (let k = 1; k < ds.length; k += 1) least = Math.min(least, ds[k - 1] - ds[k] - LEN);
    }
  }
  assert.ok(squeezed && went.a !== undefined && went.f !== undefined, "they stood, and went");
  assert.ok(went.f - went.a < 0.4, `the last moved off ${(went.f - went.a).toFixed(2)} s after the first`);
  assert.ok(least >= 1.2, `and none closed up as they went (${least.toFixed(2)} m)`);
});
