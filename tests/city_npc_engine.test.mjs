// The people's engine (docs/city/npc-engine.mjs, docs/106): its parts, one at a time.
// (The fifteen situations it is tried in as a whole: tests/city_npc_stress.test.mjs.)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CAN, FACTORS, GroundMap, INTENT, KIND as K, NPC, WEIGHTS, affordances, createEngine, isNoStop, utility } from "../docs/city/npc-engine.mjs";
import { Sim, SimWorld } from "../docs/city/npc-sim.mjs";
import { Streets } from "../docs/city/people.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const has = (mask, bit) => (mask & bit) !== 0;

//: A street: pavements 3 m wide either side of an 8 m roadway, a crosswalk at x = 0, a doorway
//: in the north wall at x = 10, a bike lane along the south kerb, a park beyond the south pavement.
function town() {
  const W = new SimWorld({ x0: -40, z0: -20, x1: 40, z1: 30 });
  W.rect(K.SIDEWALK, -40, -7, 40, -4).rect(K.ROAD, -40, -4, 40, 4).rect(K.BIKE, -40, 3, 40, 4).rect(K.SIDEWALK, -40, 4, 40, 7).rect(K.PARK, -40, 7, 40, 20);
  W.rect(K.CROSSWALK, -1.5, -4, 1.5, 4).rect(K.DOORWAY, 9.5, -8, 10.5, -7).rect(K.RAMP, -1, -5, 1, -4);
  // A stretch of the north pavement a metre wide (x 20..30).
  W.rect(K.BLOCKED, 20, -7, 30, -6).rect(K.BLOCKED, 20, -5, 30, -4);
  W.way([[-39.5, -5.5], [0, -5.5], [39.5, -5.5]]).way([[-39.5, 5.5], [0, 5.5], [39.5, 5.5]]).way([[0, -5.5], [0, 5.5]], "crossing");
  return W;
}
const agent = (id, x, z, more = {}) => ({ id, x, z, hx: 1, hz: 0, speed: 0, pace: 1.3, r: 0.28, remaining: 20, ahead: (m) => [x + m, z], ...more });

test("the affordances are the proposal's: what may be done on each kind of ground", () => {
  const wide = affordances(K.SIDEWALK, 3.2), narrow = affordances(K.SIDEWALK, 1.2);
  // A wide sidewalk: walk, stop, wait, socialise.
  for (const bit of [CAN.WALK, CAN.STOP, CAN.WAIT, CAN.SOCIAL]) assert.ok(has(wide, bit));
  // A narrow one: walk, limited stopping; no standing about, no talking.
  assert.ok(has(narrow, CAN.WALK) && has(narrow, CAN.BRIEF));
  for (const bit of [CAN.STOP, CAN.WAIT, CAN.SOCIAL]) assert.ok(!has(narrow, bit));
  // A roadway: crossed only where it is permitted; a crosswalk: crossed, never waited or talked in.
  assert.equal(affordances(K.ROAD, 8), 0);
  assert.equal(affordances(K.ROAD, 8, 0, { permitted: true }), CAN.CROSS);
  assert.equal(affordances(K.CROSSWALK, 3), CAN.CROSS);
  assert.equal(affordances(K.BIKE, 1.5), CAN.CROSS);
  // A shop entrance: in and out (its queue stands beside it, never in it).
  const door = affordances(K.DOORWAY, 1);
  assert.ok(has(door, CAN.ENTER) && has(door, CAN.WALK) && !has(door, CAN.STOP) && !has(door, CAN.WAIT) && !has(door, CAN.SOCIAL));
  // A park: walk, sit, socialise.
  const park = affordances(K.PARK, 6);
  for (const bit of [CAN.WALK, CAN.SIT, CAN.SOCIAL, CAN.WAIT]) assert.ok(has(park, bit));
  // What is going on changes it: nobody sits in the rain; nobody stands talking in a crush.
  assert.ok(!has(affordances(K.PARK, 6, 0, { rain: 1 }), CAN.SIT));
  assert.ok(!has(affordances(K.SIDEWALK, 3.2, 0.9), CAN.SOCIAL));
  for (const k of [K.ROAD, K.CROSSWALK, K.BIKE, K.DOORWAY, K.RAMP, K.BLOCKED]) assert.ok(isNoStop(k));
  for (const k of [K.SIDEWALK, K.PARK, K.PLAZA, K.ISLAND]) assert.ok(!isNoStop(k));
});

test("utility is the sum of weight times factor over the eight factors", () => {
  assert.deepEqual([...FACTORS], ["need", "urgency", "opportunity", "relationship", "cost", "feasibility", "continuity", "risk"]);
  const f = { need: 0.5, urgency: 0.4, opportunity: 1, relationship: 0.9, cost: 0.2, feasibility: 1, continuity: 0, risk: 0.1 };
  const by = FACTORS.reduce((u, k) => u + WEIGHTS.talk[k] * f[k], 0);
  assert.ok(Math.abs(utility("talk", f) - by) < 1e-12);
  // Cost and risk count against everything; being pressed counts against anything but the day's errand.
  for (const kind of Object.keys(WEIGHTS)) { assert.ok(WEIGHTS[kind].cost <= 0 && WEIGHTS[kind].risk <= 0, kind); if (kind !== "travel" && kind !== "substitute" && kind !== "abort") assert.ok(WEIGHTS[kind].urgency < 0, kind); }
  assert.ok(utility("talk", { ...f, urgency: 1 }) < utility("talk", f));
  assert.ok(utility("talk", { ...f, relationship: 0.2 }) < utility("talk", f));
  assert.equal(utility("nothing", f), -Infinity);
});

test("the ground is a byte a square, asked for only where it is needed, and bounded", () => {
  let asked = 0;
  const map = new GroundMap((x, z) => { asked += 1; return z < 0 ? K.SIDEWALK : K.ROAD; }, { maxTiles: 4 });
  assert.equal(map.kindAt(3.2, -1.1), K.SIDEWALK);
  assert.equal(map.kindAt(3.3, -1.2), K.SIDEWALK);          // (the same half-metre square: not asked twice)
  assert.equal(asked, 1);
  assert.equal(map.kindAt(3.2, 0.4), K.ROAD);
  assert.equal(map.bytes, 2048, "two 16 m tiles (north and south of z = 0), a byte a square");
  for (let i = 0; i < 40; i += 1) map.kindAt(i * 20, -5);
  assert.ok(map.tiles.size <= 4 && map.bytes <= 4096, "the oldest tiles go");
  map.forget();
  assert.equal(map.tiles.size, 0);
  // The clear ground to one side of a point, and the width of a pavement whichever way it runs.
  const W = town(), ground = new GroundMap((x, z) => W.kindAt(x, z));
  assert.ok(Math.abs(ground.widthAt(-20, -5.5) - 3) <= 0.3, `a 3 m pavement measures ${ground.widthAt(-20, -5.5)}`);
  assert.ok(ground.widthAt(25, -5.5) <= 1.2, "its narrow stretch is narrow");
  assert.equal(ground.widthAt(0, 0), 0, "a roadway is no width to stand in");
  assert.ok(NPC.max_tiles * NPC.tile * NPC.tile <= 1 << 20, "at most a megabyte of ground, ever");
});

test("the validator: nobody stops in a roadway, a crosswalk, a doorway, a bike lane or on a ramp", () => {
  const W = town(), E = createEngine({ classify: (x, z) => W.kindAt(x, z) });
  const a = agent("a", -20, -5.5);
  E.step(0, 0.1, [a]);
  const r = E.rec("a");
  for (const kind of ["stop", "wait", "talk", "sit", "watch", "queue", "yield", "abort"]) {
    for (const [x, z, where] of [[-20, 0, "road"], [0, 0, "crosswalk"], [10, -7.5, "doorway"], [-20, 3.5, "bike"], [0, -4.5, "ramp"]]) {
      const v = E.validate(r, kind, x, z, { forced: true });
      assert.equal(v.ok, false, `${kind} on the ${where}`);
      assert.match(v.reason, new RegExp(`^no_${kind}_on_${where}`));
    }
  }
  // On a wide pavement all of it but sitting; in the park, sitting too.
  for (const kind of ["stop", "wait", "talk", "watch", "queue"]) assert.equal(E.validate(r, kind, -20, -5.5).ok, true, kind);
  assert.equal(E.validate(r, "sit", -20, -5.5).ok, false);
  assert.equal(E.validate(r, "sit", -20, 12).ok, true);
  // A narrow pavement: no waiting, no talking (it would shut it).
  assert.equal(E.validate(r, "talk", 25, -5.5).ok, false);
  assert.equal(E.validate(r, "wait", 25, -5.5).ok, false);
  // A place someone else has: not theirs to take.
  E.reserved.set(E.spotKey(-18, -6), { owner: "someone", until: 99 });
  assert.equal(E.validate(r, "wait", -18, -6).reason, "reserved");
  // The host's own stops go through the same door.
  assert.equal(E.mayStop("a", 0, 0).ok, false);
  assert.equal(E.mayStop("a", -20, -5.5).ok, true);
  assert.equal(E.mayStop("nobody", 0, 0).ok, false, "even for someone the engine does not have");
  const moved = E.standNear("a", -3, 0);
  assert.ok(moved && !isNoStop(W.kindAt(moved.x, moved.z)), "a look at something from the roadway is had from the pavement");
  assert.deepEqual(E.standNear("a", -20, -5.5), { x: -20, z: -5.5 });
});

test("standing anywhere must leave the way open; a place to wait is by the wall, not at a crossing's landing", () => {
  const W = new SimWorld({ x0: -20, z0: -10, x1: 20, z1: 10 });
  W.rect(K.SIDEWALK, -20, -2, 20, 0).rect(K.ROAD, -20, 0, 20, 6).rect(K.CROSSWALK, -1.5, 0, 1.5, 6);
  const E = createEngine({ classify: (x, z) => W.kindAt(x, z) });
  const a = agent("a", -0.2, -0.6), b = agent("b", -8, -1, { speed: 0 }), c = agent("c", -7.5, -0.9, { speed: 0 });
  E.step(0, 0.1, [a, b, c]);
  // Two already stand abreast at x = -8 on a two-metre pavement: a third there would shut it.
  assert.equal(E.validate(E.rec("a"), "wait", -8, -0.3).reason, "blocks_passage");
  const spot = E.findSpot(E.rec("a"), "wait");
  assert.ok(spot, "there is somewhere to wait");
  assert.ok(!E.landing(spot.x, spot.z), `not where the crossing lands (${spot.x}, ${spot.z})`);
  assert.ok(E.landing(0, -0.4) && !E.landing(-6, -0.4));
  assert.equal(W.kindAt(spot.x, spot.z), K.SIDEWALK);
});

test("friends meet only where there is a place for both with room; otherwise it is put off", () => {
  const W = town(), ties = () => 0.95;
  const E = createEngine({ classify: (x, z) => W.kindAt(x, z), tie: ties });
  const a = agent("a", -21, -5.5), b = agent("b", -18, -5.5, { hx: -1, ahead: (m) => [-18 - m, -5.5] });
  E.step(0, 0.1, [a, b]);
  const met = E.meet(E.rec("a"), E.rec("b"), 0.95);
  assert.equal(met.ok, true);
  for (const s of [met.a, met.b]) assert.ok(has(affordances(W.kindAt(s.x, s.z), E.map.widthAt(s.x, s.z)), CAN.SOCIAL));
  assert.ok(Math.hypot(met.a.x - met.b.x, met.a.z - met.b.z) <= 1.5, "side by side");
  assert.equal(E.rec("a").act.kind, "talk");
  assert.equal(E.rec("b").act.p.with, "a");
  // Met on the narrow stretch, the place is where the pavement is wide again -- both can walk to it.
  const E1 = createEngine({ classify: (x, z) => W.kindAt(x, z), tie: ties });
  const n1 = agent("n1", 24, -5.5), n2 = agent("n2", 26, -5.5, { hx: -1 });
  E1.step(0, 0.1, [n1, n2]);
  const out = E1.meet(E1.rec("n1"), E1.rec("n2"), 0.95);
  assert.equal(out.ok, true);
  assert.ok(out.a.x < 20 || out.a.x > 30, `out of the narrow stretch (${out.a.x})`);
  // Where there is no such place at all (a pavement a metre wide all along): deferred, nothing
  // begun, and not asked again at once.
  const N = new SimWorld({ x0: -20, z0: -5, x1: 20, z1: 5 }).rect(K.SIDEWALK, -20, -1, 20, 0).rect(K.ROAD, -20, 0, 20, 4);
  const E2 = createEngine({ classify: (x, z) => N.kindAt(x, z), tie: ties });
  const c = agent("c", -1, -0.5), d = agent("d", 1, -0.5, { hx: -1 });
  E2.step(0, 0.1, [c, d]);
  const no = E2.meet(E2.rec("c"), E2.rec("d"), 0.95);
  assert.equal(no.ok, false);
  assert.equal(E2.rec("c").act, null);
  assert.ok(E2.rec("c").deferred.get("d") > 0);
  // In a hurry, no word is worth it, whoever it is.
  const E3 = createEngine({ classify: (x, z) => W.kindAt(x, z), tie: ties });
  const late = agent("e", -21, -5.5, { due: -300 }), calm = agent("f", -18, -5.5);
  E3.step(0, 0.1, [late, calm]);
  assert.equal(E3.meet(E3.rec("e"), E3.rec("f"), 0.95).reason, "not_worth_it");
  // And the host's question (npc-mind.mjs): may these two stop where they are?
  assert.equal(E.canMeet("a", "b").ok, true);
  const road = createEngine({ classify: (x, z) => W.kindAt(x, z) });
  road.step(0, 0.1, [agent("g", -0.5, 0), agent("h", 0.5, 0)]);
  assert.equal(road.canMeet("g", "h").ok, false, "never in a crosswalk");
});

test("every action has one life: propose, validate, score, plan, execute, monitor, then an end", () => {
  const W = town(), E = createEngine({ classify: (x, z) => W.kindAt(x, z) });
  const a = agent("a", -20, -5.5);
  E.step(0, 0.1, [a]);
  const r = E.rec("a");
  // Invalid: ends at VALIDATE.
  assert.equal(E.propose(r, { kind: "wait", spot: { x: -20, z: 0 } }).ok, false);
  assert.equal(E.life.wait.propose, 1);
  assert.equal(E.life.wait.invalid, 1);
  assert.equal(E.life.wait.validate, undefined);
  // Not worth breaking off the walk for: ends at SCORE.
  assert.equal(E.propose(r, { kind: "watch", spot: { x: -20, z: -6 }, draw: 0 }).reason, "not_worth_stopping_for");
  // Taken: planned (its place reserved), executed.
  const ok = E.propose(r, { kind: "wait", spot: { x: -19, z: -6.2 }, must: true, for_s: 5 });
  assert.equal(ok.ok, true);
  assert.equal(E.reservedBy(-19, -6.2), "a");
  assert.equal(r.act.state, "execute");
  for (const s of ["validate", "score", "plan", "execute"]) assert.ok(E.life.wait[s] >= 1, s);
  // Committed: a better thing must be better by a margin, and not inside the least duration.
  assert.equal(E.propose(r, { kind: "watch", spot: { x: -18, z: -6 }, draw: 1 }).reason, "committed");
  // Monitored until it is over; then its place is given up.
  let over = null;
  for (let t = 0.1; t <= 7 && over === null; t += 0.1) { E.step(+t.toFixed(1), 0.1, [a]); if (E.life.wait.complete === 1) over = t; }
  assert.ok(over > 4.9 && over < 5.6, `over when its time is (${over})`);
  assert.ok(E.life.wait.monitor >= 10);
  assert.ok(r.act === null || r.act.t0 > 4.9, "that action is ended (what comes next is another)");
});

test("two meeting where two can pass each keep to their right, and that is settled once", () => {
  const W = town(), E = createEngine({ classify: (x, z) => W.kindAt(x, z) });
  const a = agent("a", -22, -5.5, { speed: 1.3 }), b = agent("b", -16, -5.5, { speed: 1.3, hx: -1, ahead: (m) => [-16 - m, -5.5] });
  // (Held where they are for the test: the side is brought over at a sidestep's pace, not at once.)
  for (let t = 0; t < 2.4; t += 0.1) E.step(+t.toFixed(1), 0.1, [a, b]);
  const ca = E.command("a"), cb = E.command("b");
  assert.equal(ca.why, "keeping right");
  assert.equal(cb.why, "keeping right");
  // Each is sent right of their own way: to opposite sides of the pavement.
  assert.ok(ca.side > 0.5 && cb.side > 0.5, `${ca.side}, ${cb.side}`);
  assert.ok(!ca.hold && !cb.hold, "nobody stops");
  const pair = [...E.pairs.values()][0];
  assert.equal(pair.mode, "right");
  // What each means to do is there for the other to read.
  const I = E.rec("a").intent;
  assert.equal(I.length, INTENT.SIZE);
  assert.ok(I[INTENT.SPEED] > 0 && I[INTENT.SIDE] === ca.side && I[INTENT.YIELDING] === 0 && Number.isNaN(I[INTENT.STOP_X]));
});

test("who gives way is the same from either side, and never both", () => {
  const W = town(), E = createEngine({ classify: (x, z) => W.kindAt(x, z) });
  const a = agent("a", 22, -5.5), b = agent("b", 28, -5.5, { hx: -1, ahead: (m) => [28 - m, -5.5] });
  E.step(0, 0.1, [a, b]);
  const ra = E.rec("a"), rb = E.rec("b");
  const pa = { x: 19, z: -6, cost: 2 }, pb = { x: 31, z: -6, cost: 2 };
  // The same pair, asked from either end: the same one.
  assert.equal(E.givesWay(ra, pa, rb, pb), E.givesWay(rb, pb, ra, pa));
  assert.equal(E.givesWay(ra, pa, rb, pb).key, "b", "all else equal, by name");
  // The one who can stand aside does; neither can: neither.
  assert.equal(E.givesWay(ra, null, rb, pb), rb);
  assert.equal(E.givesWay(ra, pa, rb, null), ra);
  assert.equal(E.givesWay(ra, null, rb, null), null);
  // The one for whom it is nearer; the one who has waited less.
  assert.equal(E.givesWay(ra, { ...pa, cost: 9 }, rb, pb), rb);
  rb.waited = 25;
  assert.equal(E.givesWay(ra, pa, rb, pb), ra, "who has waited goes first");
});

test("a stretch only one can walk is run one way at a time, in the order people came", () => {
  const W = new SimWorld({ x0: -30, z0: -10, x1: 30, z1: 10 });
  W.rect(K.SIDEWALK, -30, -3, 30, 0).rect(K.BLOCKED, -8, -3, 8, -1);
  W.way([[-29.5, -0.5], [-8, -0.5], [8, -0.5], [29.5, -0.5]]);
  const sim = new Sim(W, { seed: "passage" });
  sim.addAgent({ id: "e1", from: [-12, -0.5], to: [29.5, -0.5] });
  sim.addAgent({ id: "e2", from: [-14, -0.5], to: [29.5, -0.5], start: 0.4 });
  sim.addAgent({ id: "w1", from: [12.5, -0.5], to: [-29.5, -0.5], start: 0.2 });
  let both = 0, seen = new Set();
  for (let i = 0; i < 900 && !sim.allDone; i += 1) {
    sim.step();
    const inside = sim.agents.filter((a) => a.arrived === null && a.active && Math.abs(a.x) < 7.5);
    for (const a of inside) seen.add(a.id);
    if (inside.some((a) => a.id.startsWith("e")) && inside.some((a) => a.id.startsWith("w"))) both += 1;
  }
  assert.equal(sim.allDone, true, JSON.stringify(sim.metrics().unfinished));
  assert.equal(both, 0, "never both ways in it at once");
  assert.equal(seen.size, 3);
  const m = sim.metrics();
  assert.equal(m.bumps + m.stop_invalid + m.deadlocks, 0);
  const P = sim.engine.passages[0];
  assert.ok(P && Math.abs(Math.abs(P.a[0]) - 8) < 1 && Math.abs(Math.abs(P.b[0]) - 8) < 1, "found as one thing, by its two mouths");
});

test("stuck: what is in the way, whether it will pass, another way, somewhere safe; and on again", () => {
  // A pavement shut by a wall that is taken away after twenty seconds: no other way round.
  const W = new SimWorld({ x0: -30, z0: -10, x1: 30, z1: 10 });
  W.rect(K.SIDEWALK, -30, -2.5, 30, 0).rect(K.ROAD, -30, 0, 30, 6).rect(K.BLOCKED, -1, -2.5, 1, 0);
  W.way([[-29.5, -1], [29.5, -1]]);
  const sim = new Sim(W, { seed: "stuck" });
  sim.addAgent({ id: "a", from: [-12, -1], to: [29.5, -1] });
  sim.run(20);
  const a = sim.byId.get("a"), c = sim.engine.command("a");
  assert.ok(a.x < -1.2, "stopped short of it");
  assert.equal(W.kindAt(a.x, a.z), K.SIDEWALK, "waiting on the pavement, not in the road");
  assert.equal(c.state, "wait");
  const counts = sim.engine.stats().counts;
  assert.ok(counts["stalled:static"] >= 1 && counts["reroute:none"] >= 1, JSON.stringify(counts));
  W.rect(K.SIDEWALK, -1, -2.5, 1, 0);
  sim.run(60, (s) => s.allDone);
  assert.equal(sim.allDone, true, "on again once it is gone");
  assert.ok(a.arrived - 20 < 45, `and promptly (${a.arrived})`);
  assert.equal(sim.metrics().stop_invalid, 0);
});

test("the same world twice gives the same moves; the order people are handed in does not matter", () => {
  const run = (seed, shuffle) => {
    const W = town(), sim = new Sim(W, { seed });
    for (let i = 0; i < 14; i += 1) sim.addAgent({ id: `p${i}`, from: [i % 2 ? -39 : 39, -5.5], to: [i % 2 ? 39 : -39, i % 3 ? -5.5 : 5.5], start: i * 1.3 });
    if (shuffle) sim.agents.reverse();
    sim.run(150, (s) => s.allDone);
    return sim.metrics();
  };
  const a = run("one"), b = run("one"), c = run("two");
  assert.equal(a.trace, b.trace);
  assert.equal(a.seconds, b.seconds);
  assert.notEqual(a.trace, c.trace, "another seed, another day");
  assert.equal(a.completed, 14);
  // (Reversed, the sim's own order of moving differs; the engine's decisions take people by name.)
  const E1 = createEngine({ seed: "s", classify: () => K.SIDEWALK }), E2 = createEngine({ seed: "s", classify: () => K.SIDEWALK });
  const people = Array.from({ length: 12 }, (_, i) => agent(`q${i}`, i * 0.9, (i % 3) * 0.7, { speed: 1 }));
  for (let t = 0; t < 2; t += 0.1) { E1.step(+t.toFixed(1), 0.1, people); E2.step(+t.toFixed(1), 0.1, [...people].reverse()); }
  for (const p of people) assert.deepEqual({ ...E1.command(p.id), goto: null }, { ...E2.command(p.id), goto: null }, p.id);
});

test("awareness and thinking are staggered: not everyone, every step", () => {
  const E = createEngine({ classify: () => K.SIDEWALK, clock: () => performance.now() });
  const people = Array.from({ length: 60 }, (_, i) => agent(`p${String(i).padStart(2, "0")}`, i * 3, 0, { speed: 1.2 }));
  const steps = 300;                                             // thirty seconds at a tenth
  for (let i = 0; i < steps; i += 1) E.step(+(i * 0.1).toFixed(1), 0.1, people);
  const s = E.stats().decide_ms;
  const awarePerSecond = s.aware_n / 60 / 30, reviewPerSecond = s.review_n / 60 / 30;
  assert.ok(awarePerSecond >= 2 && awarePerSecond <= 5, `aware ${awarePerSecond.toFixed(2)} a second each (2 to 5 Hz)`);
  assert.ok(reviewPerSecond >= 0.2 && reviewPerSecond <= 0.5, `think once every ${(1 / reviewPerSecond).toFixed(1)} s each (2 to 5 s)`);
  assert.ok(s.aware_p95 < 2, `p95 ${s.aware_p95} ms`);
  // Their own moment each: the looks of one step are a share of everyone, not all.
  const E2 = createEngine({ classify: () => K.SIDEWALK, clock: () => performance.now() });
  E2.step(0, 0.1, people); E2.step(0.1, 0.1, people);
  assert.ok(E2.stats().decide_ms.aware_n < 60);
});

test("walkers' routes over the city's streets cost more where the engine says", () => {
  const S = new Streets([{ kind: "path", pts: [[0, 0], [10, 0]] }, { kind: "path", pts: [[10, 0], [20, 0]] }, { kind: "path", pts: [[0, 0], [0, 8], [20, 8], [20, 0]] }], { snap: 0.2 });
  const a = S.nearest(0, 0, "walk"), b = S.nearest(20, 0, "walk"), mid = S.nearest(10, 0, "walk");
  assert.equal(S.search(a, b, "walk").length, 20);
  const shut = S.search(a, b, "walk", { avoid: new Map([[`${a}>${mid}`, Infinity], [`${mid}>${a}`, Infinity]]) });
  assert.equal(shut.length, 36, "round by the other way");
  const dear = S.search(a, b, "walk", { avoid: new Map([[`${mid}>${b}`, 5]]) });
  assert.equal(dear.length, 20, "a little dearer is still the way");
  assert.equal(S.search(a, b, "walk", { avoid: new Map([[`${a}>${mid}`, Infinity], [`${a}>${S.nearest(0, 8, "walk")}`, Infinity]]) }), null);
});

test("the page hands every near walker's stops, sides and words to the engine", () => {
  const view = fs.readFileSync(path.join(ROOT, "docs/city/view.mjs"), "utf8"), mind = fs.readFileSync(path.join(ROOT, "docs/city/npc-mind.mjs"), "utf8");
  assert.match(view, /const npcEngine = createNpcEngine\(/);
  assert.match(view, /npcStep\(people, now, dt\);/, "told who is where, once a frame");
  // (One on rails -- walk-rails.mjs, docs/120 -- makes no planned halt at all: its own look ahead does.)
  assert.match(view, /if \(planned\?\.stop && \(railable \|\| !npcMayStop\(id, entry\.x, entry\.z, "stop"\)\)\) planned\.stop = false;/, "a planned halt is the engine's to allow");
  assert.match(view, /npcEngine\.standNear\(id, pos\.x, pos\.z, "stop"\)/, "a look at something is had where one may stand");
  assert.match(view, /mayMeet: \(a, b\) => \{ const v = npcEngine\.canMeet\(a\.id, b\.id\)/, "a word is the engine's to allow");
  assert.match(view, /if \(pos\.moving && !engSide && !held/, "where the engine has said which side, the look-ahead does not");
  assert.match(view, /if \(hold \|\| planned\?\.stop \|\| engHold\) c\.holdWalk\(/, "its holds are carried out by the walk's own clock");
  assert.match(view, /now - h\.since > 40000/, "and never for ever on its say alone");
  assert.match(mind, /const may = mayMeet \? mayMeet\(a, b\) : null;/);
  // No second pathfinder and no second mover: the engine imports nothing but a hash.
  const engine = fs.readFileSync(path.join(ROOT, "docs/city/npc-engine.mjs"), "utf8");
  assert.deepEqual([...engine.matchAll(/^import .*$/gm)].map((m) => m[0]), ['import { hash32 } from "./people.mjs";']);
  assert.ok(!/Math\.random|Date\.now|performance\.now|fetch\(/.test(engine), "no chance, no clock of its own, no calls out");
});

test("what leaves the engine is steady: a side at a sidestep's pace, a stand that lasts, a way changed once", () => {
  const W = town(), E = createEngine({ classify: (x, z) => W.kindAt(x, z) });
  const a = agent("a", -22, -5.5, { speed: 1.3 }), b = agent("b", -16, -5.5, { speed: 1.3, hx: -1, ahead: (m) => [-16 - m, -5.5] });
  let last = 0, worst = 0;
  for (let t = 0; t < 3; t += 0.1) { E.step(+t.toFixed(1), 0.1, [a, b]); const s = E.command("a").side; worst = Math.max(worst, Math.abs(s - last)); last = s; }
  assert.ok(worst <= NPC.side_ms * NPC.aware_s + 1e-6, `no jump of side: ${worst}`);
  assert.ok(NPC.side_turn_s >= 2 && NPC.hold_min_s > 0);
  // The same thing in the way is asked about once; a trip changes its way a few times at most.
  let asked = 0;
  const B = new SimWorld({ x0: -30, z0: -10, x1: 30, z1: 10 }).rect(K.SIDEWALK, -30, -2.5, 30, 0).rect(K.BLOCKED, -1, -2.5, 1, 0);
  const E2 = createEngine({ classify: (x, z) => B.kindAt(x, z), reroute: () => { asked += 1; return "none"; } });
  const c = agent("c", -4, -1, { ahead: (m) => [-4 + m, -1] });
  for (let t = 0; t < 120; t += 0.1) E2.step(+t.toFixed(1), 0.1, [c]);
  assert.equal(asked, 1, "one wall, one asking");
  assert.ok(NPC.ways_most <= 3);
});

test("in the page a near walker's sideways steps and holds cannot dither", () => {
  const view = fs.readFileSync(path.join(ROOT, "docs/city/view.mjs"), "utf8"), stride = fs.readFileSync(path.join(ROOT, "docs/city/stride.mjs"), "utf8");
  assert.match(view, /function npcSteady\(key, was, want, dt, now\)/);
  assert.match(view, /npcSteady\(id, was0, want, dt, now\)/, "the engine's side goes through it");
  assert.match(view, /npcSteady\(`sw:\$\{id\}`, was0, want, dt, now\)/, "and so does the look-ahead's swerve");
  assert.match(view, /now - h\.since < NPC_HOLD_MIN_MS/, "a hold is kept a moment");
  assert.match(view, /NPC_SIDE_TURN_MS = 2000/);
  assert.match(stride, /orbit_rad: 2\.6/, "and the body turns on the spot before it would walk a circle");
});
