// What following every car in the real Marina found (docs/121, tools/dev/traffic/track.js): a car
// "found" on the wrong leg of a tight turn and put back there for ever; cars stood for good behind
// parked ones the rules could not see; cars nobody drove; people waited for who stood on the
// pavement; U-turns planned in the middle of a street; and anything turning where it stands.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { Drivers, SYNC_BACK_M, placeOnRoute } from "../docs/city/fleet.mjs";
import { INDOOR_WALK_MS, Streets, TURN_BOX, alongRoute } from "../docs/city/people.mjs";
import { SOLID, createSolid } from "../docs/city/solid.mjs";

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
const car = (id, route, d0, v = 10) => ({ id, key: `${id}:1`, route, limit: 12, cruise: v, length: 4.6, width: 1.85, sched: (ts) => Math.min(route.length, d0 + ts * v), unsched: (d) => (d - d0) / v });
const view = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");

test("a car part way round a turn is never found on the leg it came in by", () => {
  const S = avenues(), D = new Drivers(S);
  // In along one avenue, right at the corner, out along the cross street.
  const route = S.route(at(S, 0, 240), at(S, 240, 480), "drive");
  const turn = route.pts.findIndex((p, i) => i > 0 && i < route.pts.length - 1 && Math.abs((p[0] - route.pts[i - 1][0]) * (route.pts[i + 1][1] - p[1]) - (p[1] - route.pts[i - 1][1]) * (route.pts[i + 1][0] - p[0])) > 1);
  assert.ok(turn > 0, "the way turns");
  const c = car("c", route, route.s[turn] + 6);
  D.step(0.05, 0, [c], []);
  const st = D.stateOf("c"), d0 = st.d;
  // Drawn a few metres short, beside the leg it came in by, but facing the way it now goes.
  const out = alongRoute(route, d0, st.side), back = alongRoute(route, route.s[turn] - 5, st.side);
  D.syncTo("c", back.x, back.z, route, 1, out.yaw);
  assert.ok(st.d >= route.s[turn] - 0.5, `no further back than the corner it has turned (${(st.d - route.s[turn]).toFixed(1)} m past it)`);
  // ... and never looked for further back than a few car lengths, whatever it faces.
  const far = alongRoute(route, d0 - SYNC_BACK_M - 30, st.side);
  D.syncTo("c", far.x, far.z, route, 1, far.yaw);
  assert.ok(st.d >= d0 - SYNC_BACK_M - 1e-6 && st.d >= route.s[turn] - 0.5);
});

test("a car comes into the rules where it is drawn, not where its day has gone on to", () => {
  const S = avenues(), D = new Drivers(S);
  const route = S.route(at(S, 0, 240), at(S, 720, 240), "drive");
  // Its day has it 500 m on; it is drawn stood in its lane 100 m along.
  const c = car("lost", route, 500, 10), drawnAt = alongRoute(route, 100, (half) => half - 1.8);
  c.drawn = { x: drawnAt.x, z: drawnAt.z, yaw: drawnAt.yaw };
  D.step(0.05, 0, [c], []);
  const st = D.stateOf("lost");
  assert.ok(Math.abs(st.d - 100) < 3, `driven from where it stands (d ${st.d.toFixed(0)})`);
  assert.equal(D.tally.came_as_drawn, 1);
  // One drawn nowhere near its way keeps its day's place.
  const other = car("far", route, 500, 10); other.drawn = { x: drawnAt.x, z: drawnAt.z + 60, yaw: drawnAt.yaw };
  D.step(0.05, 0.05, [c, other], []);
  assert.ok(Math.abs(D.stateOf("far").d - 500) < 3);
  assert.deepEqual(Object.keys(placeOnRoute(route, drawnAt.x, drawnAt.z, drawnAt.yaw, 0, route.length)).sort(), ["d", "m"]);
  // The page says where each is drawn, drives whatever is drawn near you, and has one put on to
  // its day only where it cannot be seen as drawn.
  assert.match(view, /if \(off < SIM_M \|\| drawn \|\| \(off < SIM_M \* 1\.8/);
  assert.match(view, /unseen: drawn \? unseenAt\(probe\.x, probe\.z\) && hiddenCar\(drawn\.x, drawn\.z, l \/ 2\)/);
});

test("a rule-driven car is not held for a parked one: the rules are told of one that stays in its way", () => {
  const DIMS = { sedan: [1.85, 1.5, 4.6] };
  const S = createSolid();
  // (yaw pi/2 faces -x.) A parked car a metre into the lane of one driven by the rules.
  const mk = () => [{ id: "p", model: "sedan", x: 0, z: 1.0, yaw: Math.PI / 2, parked: true }, { id: "m", model: "sedan", x: 3, z: 0, yaw: Math.PI / 2, moving: true, sim: true, ends: 200 }];
  let v = mk();
  S.settle({ people: [], vehicles: v, dims: DIMS, roadAt: () => true, wallAt: () => false, dt: 0.1 });
  assert.equal(v[1].x, 3, "not held back");
  assert.deepEqual(S.log.blocked, [], "nor held by the rules");
  assert.deepEqual(S.log.inWay, [], "a touch is nothing to tell");
  for (let k = 0; k < Math.ceil(SOLID.in_way_s / 0.1) + 1; k += 1) { v = mk(); S.settle({ people: [], vehicles: v, dims: DIMS, roadAt: () => true, wallAt: () => false, dt: 0.1 }); }
  assert.deepEqual(S.log.inWay.map((o) => o.id), ["p"], "one that stays in its way is told to the rules");
  // Pulling in to its own spot between parked cars it is let finish.
  const T = createSolid();
  for (let k = 0; k < 12; k += 1) { v = mk(); v[1].ends = 4; T.settle({ people: [], vehicles: v, dims: DIMS, roadAt: () => true, wallAt: () => false, dt: 0.1 }); }
  assert.deepEqual(T.log.inWay, []); assert.equal(v[1].x, 3);
  // One put down by its day alone (not driven) is still set clear, as before.
  const U = createSolid(); v = mk(); delete v[1].sim;
  U.settle({ people: [], vehicles: v, dims: DIMS, roadAt: () => true, wallAt: () => false });
  assert.ok(v[1].x > 3);
});

test("no way is planned back the way it came in the middle of a street", () => {
  const S = avenues();
  S.maneuver = { straight_s: 0, right_s: 2, left_s: 8, uturn_s: 30 };
  const a = at(S, 120, 240), b = at(S, 240, 240), mid = at(S, 120, 120);
  assert.equal(S.turnCost(a, b, a), TURN_BOX.ban_s, "at a crossroads: round the block instead");
  assert.ok(S.turnCost(a, b, mid) < TURN_BOX.ban_s);
  // Nor by two turns a few metres apart: found as from the node behind, the way goes on and round.
  const behind = at(S, 0, 240), here = at(S, 120, 240), back = at(S, 0, 360);
  const round = S.search(here, back, "drive", { from: behind });
  assert.ok(round && !(round.ids[1] === behind), "not straight back to where it came from");
  // Only at a street's dead end is there no going on.
  const cul = new Streets([{ kind: "street", id: "c", pts: [[0, 0], [60, 0]], lanes: 2, road_m: 9, highway: "residential" }]);
  cul.maneuver = S.maneuver;
  const e0 = cul.nearest(0, 0, "drive"), e1 = cul.nearest(60, 0, "drive");
  assert.equal(cul.turnCost(e0, e1, e0), 30);
});

test("nothing turns where it stands: a car as it rolls, a person at a body's pace with their legs stepping", () => {
  assert.match(view, /const most = m \/ \(v\.bike \|\| v\.model === "bike" \? BIKE_TURN_M : CAR_TURN_M\) \+ 0\.004;/);
  assert.match(view, /syncDrawn\(solidCars\);\s+steadyYaw\(solidCars\);/);
  assert.match(view, /if \(!e\.moving && Math\.abs\(d\) > PERSON_STEP_TURN_RAD_S \* Math\.min\(dt, 0\.1\)\) \{ e\.moving = true; e\.speed = 0\.6; e\.turning = true;/);
});

test("a driver does not wait for someone stood on the pavement as drawn", () => {
  const S = avenues(), D = new Drivers(S);
  const route = S.route(at(S, 0, 240), at(S, 720, 240), "drive");
  const c = car("c", route, 60, 8);
  // Stood in its lane's line by the street's mapped width, 30 m ahead -- on the pavement as drawn.
  const p = alongRoute(route, 95, (half) => half - 1.2);
  const run = (road) => { const d = new Drivers(S), why = new Set(); let far = 0; for (let t = 0; t < 12; t += 0.05) { const r = d.step(0.05, t, [c], [{ id: "w", x: p.x, z: p.z, road }]); far = r.cars[0].d; if (r.cars[0].reason) why.add(r.cars[0].reason); } return { far, why }; };
  const off = run(false), on = run(true);
  assert.ok(off.far > 99 && !off.why.has("someone in the road"), "driven on past them (to the light beyond)");
  assert.ok(on.why.has("someone in the road"), "one stood in the road as drawn is still stopped for");
  assert.match(view, /road: Boolean\(ctx\.roadAt\(q\.x, q\.z\)\)/);
});

test("behind glass: seen with a margin, sat where they sit, and across the floor at a walk", () => {
  assert.match(view, /if \(far > \(indoorShown\.has\(id\) \? INDOOR_KEEP_M : INDOOR_SEEN_M\)\)/);
  assert.match(view, /if \(pos\.gesture\?\.kind === "sit"\) pos\.at_y = seen\.F\.y; else placeInShop\(pos, e\.p, id, seen\.F\);/);
  // A customer between two spots of a shop's floor takes as long as the walk is.
  const people = readFileSync(new URL("../docs/city/people.mjs", import.meta.url), "utf8");
  assert.match(people, /const f = Math\.min\(1, \(sec - slot \* 18\) \/ Math\.max\(1\.5, Math\.min\(16, Math\.hypot\(a1 - a0, d1 - d0\) \/ INDOOR_WALK_MS\)\)\);/);
  assert.ok(INDOOR_WALK_MS <= 1.2);
});
