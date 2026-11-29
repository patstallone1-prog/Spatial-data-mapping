// The way there once the phone is away: turns, which way, onto what; where you are along it.
import test from "node:test";
import assert from "node:assert/strict";
import { guidePlan, guideStep, guideWords, namesFor } from "../docs/city/phone/guide-plan.mjs";

// North is -z: walking north (z falling) then east (x rising) is a right turn.
const north_then_east = [[0, 0], [0, -100], [80, -100]];

test("a bend is a turn, the right way round, onto the next street", () => {
  const plan = guidePlan(north_then_east, [null, "Chestnut Street"]);
  assert.equal(plan.length, 180);
  assert.equal(plan.turns.length, 1);
  assert.equal(plan.turns[0].dir, "right");
  assert.equal(plan.turns[0].onto, "Chestnut Street");
  const west = guidePlan([[0, 0], [0, -100], [-80, -100]]);
  assert.equal(west.turns[0].dir, "left");
  // A gentle curve is not a turn.
  assert.equal(guidePlan([[0, 0], [0, -50], [10, -100]]).turns.length, 0);
});

test("guideStep: along, left, the next turn and its distance; arrival and lost", () => {
  const plan = guidePlan(north_then_east, [null, "Chestnut Street"]);
  const a = guideStep(plan, 1, -40);
  assert.equal(a.i, 0);
  assert.ok(Math.abs(a.along - 40) < 1e-6);
  assert.ok(Math.abs(a.toNext - 60) < 1e-6);
  assert.equal(a.next.dir, "right");
  assert.equal(guideWords(a, { short: (t) => t.replace("Street", "St") }), "Turn right onto Chestnut St in 60 m");
  const b = guideStep(plan, 40, -101, a.i);
  assert.equal(b.i, 1);
  assert.equal(b.next, null);
  assert.equal(guideWords(b), "Go on 40 m");
  assert.equal(guideStep(plan, 75, -100, 1).arrived, true);
  assert.equal(guideWords(guideStep(plan, 75, -100, 1)), "You are there");
  assert.equal(guideStep(plan, 300, 200, 0).lost, true);
});

test("namesFor puts each street's name on its piece, none on the walks to and from it", () => {
  const streets = { edges: { 1: [{ to: 2, name: "Bay Street" }], 2: [{ to: 3, name: "Fillmore Street" }] } };
  const route = { ids: [1, 2, 3], pts: [[0, 0], [0, -100], [80, -100]] };
  const pts = [[2, 3], ...route.pts, [82, -98]];
  assert.deepEqual(namesFor(streets, route, pts), [null, "Bay Street", "Fillmore Street", null]);
  assert.deepEqual(namesFor(null, route, pts), [null, null, null, null]);
});
