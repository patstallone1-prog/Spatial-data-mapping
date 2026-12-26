// Stalls off a lane -- down the middle of a street beside its island, or at the kerb (docs/135c;
// the owner, 2026-12-16: "cars need to know how to park in these types of spots -- the current NPCs
// are confused on how to treat it, causing jams"). In: along the lane beside the stalls, slowed,
// signalling, round into the stall nose first. Out: signal on, the lane looked along until it is
// clear, backed out round into the lane facing the way it runs, and away along it. Never by the
// street's other half across the island.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cityTime, loadRules } from "../docs/city/core.mjs";
import { City, Drivers, PULL, Roster, STREET_STALL, alongBackOut, streetBackOutPath, streetStallFrame } from "../docs/city/fleet.mjs";
import { LANE, Streets, alongRoute, islandReach, setLaneIslands } from "../docs/city/people.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const dt = 0.05;
// Fillmore north of Chestnut, simplified: a divided street, x east and z south. Southbound at x -6,
// northbound at x +6 (north is -z), a narrow island between, cross streets at z 0 and z 400.
function divided() {
  return new Streets([
    { kind: "street", pts: [[-6, 0], [-6, 400]], lanes: 2, oneway: 1, road_m: 8, id: "sb", name: "Fillmore Street" },
    { kind: "street", pts: [[6, 400], [6, 0]], lanes: 2, oneway: 1, road_m: 8, id: "nb", name: "Fillmore Street" },
    { kind: "street", pts: [[-200, 0], [-6, 0], [6, 0], [200, 0]], lanes: 2, oneway: 0, road_m: 10, id: "north", name: "Bay Street" },
    { kind: "street", pts: [[-200, 400], [-6, 400], [6, 400], [200, 400]], lanes: 2, oneway: 0, road_m: 10, id: "south", name: "Chestnut Street" },
  ]);
}
// A stall on the island's east side, entered from the northbound lane: nose in to the north-west.
const STALL = { x: 1.9, z: 200, yaw: Math.PI / 4, street: { tx: 0, tz: -1, depth: 5.2 } };

test("a stall off a lane: which side of the lane it is, where its line meets the lane", () => {
  const F = streetStallFrame(STALL);
  assert.equal(F.side, -1, "on the left of the northbound lane");
  assert.ok(Math.abs(F.sin - Math.SQRT1_2) < 1e-9);
  // (Its line meets the lane's line clear_m past its foot: depth/2 + clear across from its middle.)
  assert.ok(Math.abs(F.entry.x - STALL.x - (5.2 / 2 + STREET_STALL.clear_m)) < 1e-9, `${F.entry.x}`);
  assert.ok(F.entry.z > STALL.z, "behind it along the lane");
  // At the kerb on the right of a lane: the right side.
  assert.equal(streetStallFrame({ x: 0, z: 0, yaw: -Math.PI / 4, street: { tx: 0, tz: -1, depth: 5.2 } }).side, 1);
});

test("backing out of a stall off a lane: straight back, round into the lane, facing the way it runs, on the lane's line", () => {
  for (const spot of [STALL, { x: 10, z: 50, yaw: -Math.PI / 4, street: { tx: 0, tz: -1, depth: 5.2 } }, { x: 0, z: 0, yaw: Math.PI / 4 + Math.PI / 2, street: { tx: -1, tz: 0, depth: 5.2 } }]) {
    const path = streetBackOutPath(spot), end = path.at(-1), F = streetStallFrame(spot);
    const fx = -Math.sin(end.yaw), fz = -Math.cos(end.yaw);
    assert.ok(fx * F.tx + fz * F.tz > 0.999, `faces the lane's way (${fx.toFixed(2)}, ${fz.toFixed(2)})`);
    // On the lane's line: as far across from the stall as its entry.
    const rx = -F.tz, rz = F.tx, across = (p) => (p.x - spot.x) * rx + (p.z - spot.z) * rz;
    assert.ok(Math.abs(across(end) - across(F.entry)) < 0.05, `on the lane (${across(end).toFixed(2)} vs ${across(F.entry).toFixed(2)})`);
    // Behind where it stood, along the lane: it backs out against the traffic's way, not ahead into it.
    assert.ok((end.x - spot.x) * F.tx + (end.z - spot.z) * F.tz < 0);
    for (let i = 1; i < path.length; i += 1) {
      const a = path[i - 1], b = path[i], dx = b.x - a.x, dz = b.z - a.z, m = Math.hypot(dx, dz), y = (a.yaw + b.yaw) / 2;
      if (m < 1e-6) continue;
      assert.ok((dx * -Math.sin(y) + dz * -Math.cos(y)) / m < -0.97, `step ${i} goes backwards along the body`);
    }
    assert.ok(path.length_m > 4 && path.length_m < 14, `${path.length_m}`);
  }
});

test("only the way along the lane: the nearest edge driven toward the north, not the southbound half", () => {
  const S = divided(), F = streetStallFrame(STALL);
  // From the stall's entry the southbound half's line is nearer than nothing: asked for northbound only.
  const f = S.nearestDriveEdge(F.entry.x, F.entry.z, 45, [F.tx, F.tz]);
  assert.ok(f && Math.abs(f.x - 6) < 1e-6, `the northbound line (${f?.x})`);
  assert.ok(f.ab || f.ba);
  const any = S.nearestDriveEdge(-1, 200, 45);
  assert.ok(any && Math.abs(any.x + 6) < 1e-6, "(without it, the nearer southbound half)");
  assert.equal(LANE(3, "stall"), 0, "a stall's own line has no lane offset");
});

function cityOn(S) {
  const roster = new Roster(R, { seed: "stalls" });
  return new City(R, roster, S, { seed: "stalls", timeAt: (ms) => cityTime(ms, R.clock.zone) });
}
const car = { id: "veh:test:1", model: "sedan" };

test("into a stall down the middle: up the northbound lane, slowed beside the stalls, round into it nose first", () => {
  const S = divided(), city = cityOn(S);
  const from = S.nearest(-150, 400, "drive"), to = "P";
  city.spots.set(`${car.id}:${to}`, { garage: false, gateway: false, lot: true, stall: "s", node: S.nearest(6, 200, "drive", 400), x: STALL.x, z: STALL.z, yaw: STALL.yaw, door: { x: STALL.x, z: STALL.z }, place: to, street: STALL.street });
  const route = city.legRoute({ cab: car, vehicle: car.id, from, to });
  assert.ok(route, "a way there");
  const n = route.pts.length, [P0, E, Sx] = route.pts.slice(-3);
  assert.deepEqual(route.classes.slice(-3), ["stall", "stall", "stall"]);
  assert.ok(Math.abs(Sx[0] - STALL.x) < 1e-9 && Math.abs(Sx[1] - STALL.z) < 1e-9, "ends in the stall");
  const F = streetStallFrame(STALL);
  assert.ok(Math.hypot(E[0] - F.entry.x, E[1] - F.entry.z) < 1e-9, "turns in where its line meets the lane");
  assert.ok(P0[1] > E[1] && Math.abs(P0[0] - E[0]) < 1e-9, "along the lane to it, northward");
  // Never west of the island on its way in: the southbound half is not driven.
  for (let i = 0; i < n; i += 1) if (route.pts[i][1] < 380 && route.pts[i][1] > 20) assert.ok(route.pts[i][0] > 0, `point ${i} ${route.pts[i]} west of the island`);
  assert.ok(route.endSpot?.streetStall?.side === -1, "the left signal for it");
  // Driven: slowed beside the stalls, the left signal on, and in.
  const D = new Drivers(S), c = { id: "p", key: "p:1", route, sched: () => 0, unsched: () => 1e9, limit: 11, cruise: 11, limitAt: (cls) => (cls === "stall" ? 3 : 11), length: 4.6, width: 1.85 };
  let t = 0, fastBeside = 0, signal = 0, arrived = false;
  for (; t < 120 && !arrived; t += dt) {
    const out = D.step(dt, t, [c], []).cars.find((q) => q.id === "p");
    const st = D.stateOf("p"), left = route.length - st.d;
    if (left < STREET_STALL.entry_m + 6 && st.v > STREET_STALL.in_slow + 0.6) fastBeside += 1;
    if (left < 20 && st.signal === -1) signal += 1;
    if (out?.arrived || st.d >= route.length - 0.6) arrived = true;
  }
  assert.ok(arrived, "in the stall");
  assert.equal(fastBeside, 0, "slow beside the stalls");
  assert.ok(signal > 0, "signalling");
});

test("out of a stall down the middle: signal, wait for the lane, back out round into it, away north", () => {
  const S = divided(), city = cityOn(S), to = S.nearest(150, 0, "drive");
  city.spots.set(`${car.id}:P`, { garage: false, gateway: false, lot: true, stall: "s", node: S.nearest(6, 200, "drive", 400), x: STALL.x, z: STALL.z, yaw: STALL.yaw, door: { x: STALL.x, z: STALL.z }, place: "P", street: STALL.street });
  const route = city.legRoute({ cab: car, vehicle: car.id, from: "P", to });
  assert.ok(route?.startSpot?.streetStall, "a stall off a lane to start from");
  assert.deepEqual(route.classes.slice(0, 2), ["stall", "stall"]);
  const end = route.startSpot.back.at(-1);
  assert.ok(Math.hypot(route.pts[0][0] - end.x, route.pts[0][1] - end.z) < 1e-9, "the trip starts where the back-out ends");
  for (const [x, z] of route.pts) if (z > 20 && z < 380) assert.ok(x > 0, `not over the island to the southbound half (${x}, ${z})`);
  // A car coming up the lane 40 m short of the stall at 11 m/s: waited for.
  const through = city.legRoute({ cab: { id: "veh:test:2", model: "sedan" }, vehicle: "veh:test:2", from: S.nearest(150, 400, "drive"), to: S.nearest(-150, 0, "drive") });
  const D = new Drivers(S);
  const c = { id: "p", key: "p:1", route, sched: () => 0, unsched: () => 1e9, limit: 11, cruise: 11, length: 4.6, width: 1.85 };
  const startD = (() => { let best = 0, bd = Infinity; for (let d = 0; d < through.length; d += 0.5) { const q = alongRoute(through, d); const m = Math.hypot(q.x - 6, q.z - 245); if (m < bd) { bd = m; best = d; } } return best; })();
  const o = { id: "o", key: "o:1", route: through, sched: () => startD, unsched: () => 1e9, limit: 11, cruise: 11, length: 4.6, width: 1.85 };
  const phases = new Set();
  let t = 0, backedWhileComing = false;
  for (; t < 40; t += dt) {
    const out = D.step(dt, t, [c, o], []).cars.find((q) => q.id === "p");
    if (out?.pull) phases.add(out.pull.phase);
    const st = D.stateOf("p"), ost = D.stateOf("o"), op = ost ? alongRoute(through, ost.d) : null;
    // (Coming: still short of where it backs out to, within the distance it looks along the lane.)
    if (st.pull?.phase === "back" && op && op.z > end.z + 1 && op.z < end.z + STREET_STALL.look_m - 5 && ost.v > 1) backedWhileComing = true;
    if (t < PULL.signal_s - 0.1) assert.equal(st.signal, 1, "its signal on for the way it goes out");
  }
  for (const p of ["look", "back", "merge"]) assert.ok(phases.has(p), `went through ${p}: ${[...phases]}`);
  assert.equal(backedWhileComing, false, "not backed out in front of the car coming");
  assert.ok(D.stateOf("p").d > 30 && !D.stateOf("p").pull, "away up the lane");
  assert.ok((D.tally.pull_street || 0) === 1 && (D.tally.left_street_stall || 0) === 1, JSON.stringify(D.tally));
});

test("a car that stops behind one backing out, and it for that car: neither stands there for good", () => {
  for (const behind of [6, 7, 8, 9, 10, 12]) for (const half of [0.2, 0.5, 0.8]) {
    const S = divided(), city = cityOn(S), to = S.nearest(150, 0, "drive");
    city.spots.set(`${car.id}:P`, { garage: false, gateway: false, lot: true, stall: "s", node: S.nearest(6, 200, "drive", 400), x: STALL.x, z: STALL.z, yaw: STALL.yaw, door: { x: STALL.x, z: STALL.z }, place: "P", street: STALL.street });
    const route = city.legRoute({ cab: car, vehicle: car.id, from: "P", to }), end = route.startSpot.back.at(-1);
    const through = city.legRoute({ cab: { id: "veh:test:2", model: "sedan" }, vehicle: "veh:test:2", from: S.nearest(150, 400, "drive"), to: S.nearest(-150, 0, "drive") });
    let startD = 0, bd = Infinity; for (let d = 0; d < through.length; d += 0.5) { const q = alongRoute(through, d), m = Math.hypot(q.x - 6, q.z - end.z - behind); if (m < bd) { bd = m; startD = d; } }
    // (Round the corner and up behind it when it is part of the way out: too near to have been waited for.)
    const D = new Drivers(S), c = { id: "p", key: "p:1", route, sched: () => 0, unsched: () => 1e9, limit: 11, cruise: 11, length: 4.6, width: 1.85 }, o = { id: "o", key: "o:1", route: through, sched: () => startD, unsched: () => 1e9, limit: 11, cruise: 11, length: 4.6, width: 1.85 };
    let there = false; for (let t = 0; t < 70; t += dt) { there ||= (D.stateOf("p")?.pull?.u || 0) > half; D.step(dt, t, there ? [c, o] : [c], []); }
    assert.ok(D.stateOf("p").d > 30, `${behind} m behind, ${half} of the way out: it stands at ${D.stateOf("p").d.toFixed(1)}, ${JSON.stringify(D.stateOf("p").pull)}`);
    assert.ok(D.stateOf("o").d > startD + 30, `${behind} m, ${half}: the one behind stands`);
  }
});

test("the lanes keep off the band of stalls down the middle as off an island", () => {
  const S = divided(), route = S.route(S.nearest(6, 400, "drive"), S.nearest(6, 0, "drive"), "drive");
  // The island x -1..1, and the band of stalls along it, x 1..6.2 (z 100..300).
  setLaneIslands([[[-1, 100], [1, 100], [1, 300], [-1, 300]], [[1, 100], [6.2, 100], [6.2, 300], [1, 300]]]);
  try {
    let i = 0; while (i + 1 < route.pts.length && !(route.pts[i][1] > 150 && route.pts[i + 1][1] < 150) && !(Math.abs(route.pts[i][0] - 6) < 0.5 && route.pts[i][1] >= 300 && route.pts[i + 1][1] <= 100)) i += 1;
    const reach = islandReach(route, i, route.halves[i]);
    assert.ok(reach !== null && reach > -0.1, `the band reaches ${reach} right of the northbound line`);
  } finally { setLaneIslands(null); }
});

test("never on past the stall's run-in and back: the way along the lane only goes forward", () => {
  // Northbound with a node just short of the stall (a driveway's, say): the way ends there.
  const S = new Streets([
    { kind: "street", pts: [[-6, 0], [-6, 400]], lanes: 2, oneway: 1, road_m: 8, id: "sb" },
    { kind: "street", pts: [[6, 400], [6, 205], [6, 0]], lanes: 2, oneway: 1, road_m: 8, id: "nb" },
    { kind: "street", pts: [[-200, 0], [-6, 0], [6, 0], [200, 0]], lanes: 2, oneway: 0, road_m: 10, id: "north" },
    { kind: "street", pts: [[-200, 400], [-6, 400], [6, 400], [200, 400]], lanes: 2, oneway: 0, road_m: 10, id: "south" },
    { kind: "street", pts: [[6, 205], [60, 205]], lanes: 2, oneway: 0, road_m: 8, id: "drive" },
  ]);
  const city = cityOn(S);
  for (const stall of [STALL, { ...STALL, z: 212 }, { ...STALL, z: 196 }]) {
    city.spots.clear?.();
    city.spots.set(`${car.id}:P`, { garage: false, gateway: false, lot: true, stall: "s", node: S.nearest(6, stall.z, "drive", 400), x: stall.x, z: stall.z, yaw: stall.yaw, door: { x: stall.x, z: stall.z }, place: "P", street: stall.street });
    for (const [from, to] of [[S.nearest(-150, 400, "drive"), "P"], ["P", S.nearest(150, 0, "drive")]]) {
      const route = city.legRoute({ cab: car, vehicle: car.id, from, to });
      assert.ok(route, `a way (${stall.z}, ${from} -> ${to})`);
      // Along x = 2..10 (the northbound half), z only ever falls: north, never back.
      let last = Infinity;
      for (const [x, z] of route.pts) {
        if (x < 1 || x > 12 || z < 20 || z > 380) continue;
        assert.ok(z <= last + 1e-6, `back south at ${x.toFixed(1)}, ${z.toFixed(1)} (after ${last.toFixed(1)}) on ${from} -> ${to}: ${JSON.stringify(route.pts.map(([a, b]) => [+a.toFixed(1), +b.toFixed(1)]))}`);
        last = z;
      }
    }
  }
});

test("two given one stall: neither is set along its own heading, out into the lane", async () => {
  const { LiveCity } = await import("../server/live/sim.mjs"), other = { id: "x", model: "sedan", x: 0, z: 0, yaw: 0.9, parked: true };
  const at = (noseIn) => LiveCity.prototype.besideOthers.call({ setAlong: new Map(), parkedNow: [other], vehicles: [], city: { footprintAt: () => null } }, { id: "y", model: "sedan", x: 0, z: 0, yaw: 0.9, parked: true, noseIn });
  const stall = at(true), kerb = at(false); assert.deepEqual([stall.x, stall.z], [0, 0]); assert.ok(Math.hypot(kerb.x, kerb.z) > 4, "at the kerb the later one goes along it");
});
