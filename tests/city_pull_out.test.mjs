// Pulling out of a parked place (docs/133, fleet.mjs PULL): at the kerb, stood with the left
// signal on, out only when the lane is clear and nobody is coming, slowly along an arc, the signal
// off once out; in a lot, backed out of the stall round to face the way out, across the lot,
// stood at its edge with the signal for its turn, onto the street when it is clear. And a bicycle
// is never put on the middle line.
import assert from "node:assert/strict";
import test from "node:test";
import { Drivers, PULL, alongBackOut, backOutPath } from "../docs/city/fleet.mjs";
import { BIKE_LANE, LANE_MIN_PARKED_M, Streets } from "../docs/city/people.mjs";

const dt = 0.05;
// Two blocks east-west: a node at x 300 to start from mid-street.
const streets = () => new Streets([{ kind: "street", pts: [[0, 0], [300, 0]], lanes: 2, oneway: 0, road_m: 10, id: "a" }, { kind: "street", pts: [[300, 0], [600, 0]], lanes: 2, oneway: 0, road_m: 10, id: "b" }]);
const carOn = (id, route, at, extra = {}) => ({ id, key: `${id}:1`, route, sched: () => at, unsched: () => 1e9, limit: 12, cruise: 12, length: 4.6, width: 1.85, ...extra });

test("out of a kerb spot: stood with the left signal on, then slowly out along the arc, the signal off once out", () => {
  const S = streets(), r = S.route(S.nearest(300, 0, "drive"), S.nearest(600, 0, "drive"), "drive");
  // (Parked on the right of the eastbound way: south of the line, z > 0.)
  const route = { ...r, startSpot: { x: 300, z: 3.4, yaw: -Math.PI / 2, kerb: true } };
  const D = new Drivers(S), c = carOn("p", route, 0);
  let t = 0;
  for (; t < PULL.signal_s - 0.2; t += dt) D.step(dt, t, [c], []);
  assert.equal(D.stateOf("p").v, 0, "stood while it signals");
  assert.equal(D.stateOf("p").signal, -1, "the left signal");
  let most = 0, outAt = null;
  const kerb = D.stateOf("p").dodge;
  assert.ok(kerb > 1, `its body out at the kerb while it waits (${kerb})`);
  for (; t < 14; t += dt) {
    D.step(dt, t, [c], []);
    const st = D.stateOf("p");
    if (st.pull?.phase === "arc") most = Math.max(most, st.v);
    if (outAt === null && !st.pull) outAt = st.d;
  }
  assert.ok(D.stateOf("p").d > 25, "gone");
  assert.ok(most <= PULL.speed + 0.01 && most > 0.5, `out at ${most.toFixed(2)} m/s`);
  // Steered out over a car's length and more, not slid across in a step.
  assert.ok(outAt > 4 && outAt < 30, `in its lane ${outAt?.toFixed(1)} m on`);
  assert.equal(D.stateOf("p").signal || 0, 0, "signal off once out");
  assert.equal(D.stateOf("p").pull ?? null, null);
});

test("out of a kerb spot with a car coming up the lane: it waits for it to pass", () => {
  const S = streets(), r = S.route(S.nearest(300, 0, "drive"), S.nearest(600, 0, "drive"), "drive");
  const through = S.route(S.nearest(0, 0, "drive"), S.nearest(600, 0, "drive"), "drive");
  const D = new Drivers(S), c = carOn("p", { ...r, startSpot: { x: 300, z: 3.4, yaw: -Math.PI / 2, kerb: true } }, 0);
  // 40 m short of the spot at 12 m/s: there in about three seconds.
  const o = carOn("o", through, 260);
  let t = 0, movedBefore = false;
  for (; t < 8; t += dt) {
    D.step(dt, t, [c, o], []);
    const op = D.stateOf("o").d, me = D.stateOf("p");
    if (op < 300 - 2 && me.v > 0.1) movedBefore = true;
  }
  assert.equal(movedBefore, false, "not out in front of the car coming");
  for (; t < 20; t += dt) D.step(dt, t, [c, o], []);
  assert.ok(D.stateOf("p").d > 20, "out after it");
});

test("the back-out of a stall: straight back, then round a quarter turn to face the way out", () => {
  // Nose-in facing north (yaw 0 faces -z), the way out to the east.
  const path = backOutPath({ x: 0, z: 0, yaw: 0 }, { x: 40, z: 10 });
  const end = path.at(-1);
  assert.ok(end.z > PULL.back_straight_m, "backed out of the stall (south)");
  const fx = -Math.sin(end.yaw), fz = -Math.cos(end.yaw);
  assert.ok(fx > 0.95, `faces east at the end (${fx.toFixed(2)}, ${fz.toFixed(2)})`);
  // Never sideways: each step is along the body, backwards.
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1], b = path[i], dx = b.x - a.x, dz = b.z - a.z, m = Math.hypot(dx, dz), y = (a.yaw + b.yaw) / 2;
    const along = (dx * -Math.sin(y) + dz * -Math.cos(y)) / m;
    assert.ok(along < -0.97, `step ${i} goes backwards along the body (${along.toFixed(2)})`);
  }
  assert.ok(Math.abs(path.length_m - (PULL.back_straight_m + PULL.back_r_m * Math.PI / 2)) < 0.05);
  const mid = alongBackOut(path, 0.5);
  assert.ok(mid.z > 0 && mid.z < end.z + 0.01);
});

test("out of a lot: backed out, across the lot, stood at its edge, onto the street when it is clear", () => {
  const S = streets(), r = S.route(S.nearest(300, 0, "drive"), S.nearest(600, 0, "drive"), "drive");
  // A lot north of the street at x 300: the stall nose-in facing north, the drive down to (300, 0).
  const stall = { x: 300, z: -30, yaw: 0 }, back = backOutPath(stall, { x: 300, z: 0 }), a = back.at(-1);
  const L0 = Math.hypot(300 - a.x, 0 - a.z);
  const route = { ...r, pts: [[a.x, a.z], ...r.pts], s: [0, ...r.s.map((x) => x + L0)], halves: [3, ...r.halves], classes: ["service", ...r.classes], parks: [null, ...r.parks],
    ids: [-1, ...r.ids], lanes: [2, ...r.lanes], oneways: [false, ...r.oneways], bikes: [null, ...r.bikes], twins: [null, ...r.twins], length: r.length + L0,
    startSpot: { ...stall, lot: true, back } };
  const D = new Drivers(S), c = carOn("p", route, 0);
  const phases = new Set();
  let t = 0, stoodAtEdge = 0, edgeD = null;
  for (; t < 40; t += dt) {
    const out = D.step(dt, t, [c], []).cars.find((q) => q.id === "p");
    if (out?.pull) phases.add(out.pull.phase);
    const st = D.stateOf("p");
    if (st.pull?.phase === "exit") { stoodAtEdge += dt; edgeD = st.d; assert.ok(st.v < 0.1, `stood (${st.v})`); }
  }
  for (const p of ["back", "lot", "exit", "merge"]) assert.ok(phases.has(p), `went through ${p}: ${[...phases]}`);
  assert.ok(stoodAtEdge >= PULL.exit_stop_s - dt, `stood ${stoodAtEdge.toFixed(1)} s at the lot's edge`);
  assert.ok(edgeD < L0 - 3, `stood short of the carriageway (${edgeD?.toFixed(1)} of ${L0.toFixed(1)} m)`);
  assert.ok(D.stateOf("p").d > L0 + 30, "and away along the street");
});

test("cars given one and the same place in a car park all get out of it", () => {
  const S = streets(), r = S.route(S.nearest(300, 0, "drive"), S.nearest(600, 0, "drive"), "drive");
  const lot = (dx) => { const stall = { x: 300 + dx, z: -30, yaw: 0 }, back = backOutPath(stall, { x: 300, z: 0 }), a = back.at(-1), L0 = Math.hypot(300 - a.x, a.z);
    return { ...r, pts: [[a.x, a.z], ...r.pts], s: [0, ...r.s.map((x) => x + L0)], halves: [3, ...r.halves], classes: ["service", ...r.classes], parks: [null, ...r.parks], ids: [-1, ...r.ids], lanes: [2, ...r.lanes], oneways: [false, ...r.oneways], bikes: [null, ...r.bikes], twins: [null, ...r.twins], length: r.length + L0, startSpot: { ...stall, lot: true, back } }; };
  // (Each a hand's width off the last, as they stand: the first way back out of one goes further into another.)
  const D = new Drivers(S), cars = [0, -0.4, 0.4].map((dx, k) => carOn(`p${k}`, lot(dx), 0));
  for (let t = 0; t < 150; t += dt) D.step(dt, t, cars, []);
  for (const c of cars) assert.ok(D.stateOf(c.id).d > 60, `${c.id} stands at ${D.stateOf(c.id).d.toFixed(1)}, ${JSON.stringify(D.stateOf(c.id).pull)}`);
});

test("a bicycle is never put on the street's middle line", () => {
  for (const half of [2.2, 3, 3.4, 3.7, 4, 4.5]) for (const cls of ["residential", "tertiary", "arterial"]) for (const park of [true, false, null]) {
    const x = BIKE_LANE(half, cls, park);
    assert.ok(x >= Math.min(LANE_MIN_PARKED_M, half - 0.6) - 1e-9, `half ${half} ${cls} park ${park}: ${x}`);
    assert.ok(x <= half, "nor past the kerb");
  }
  // (A wide street keeps the line it had, out of the parked cars' doors.)
  assert.equal(BIKE_LANE(6, "residential", true), 6 - 3.3 + 0.2 - 0.6);
});
