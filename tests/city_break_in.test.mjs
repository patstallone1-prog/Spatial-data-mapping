// The break-in bar (docs/city/break-in.mjs): its stripes, its speed by value, how a try is marked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { barOf, carValue, crossingS, judge, lockOf } from "../docs/city/break-in.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity(), B = R.crime.break_in;

test("bars differ, and each keeps to its numbers", () => {
  const seen = new Set();
  for (let i = 0; i < 400; i += 1) {
    const { stripes } = barOf(R, `t${i}`, 20000); seen.add(stripes.length);
    assert.ok(stripes.length >= 4 && stripes.length <= 7);
    let last = 0;
    for (const [a, b] of stripes) { assert.ok(a > last + 0.02, `${a} after ${last}`); assert.ok(b - a >= B.stripe[0] - 2e-4 && b - a <= B.stripe[1] + 2e-4); last = b; }
    assert.ok(last < 0.99);
  }
  assert.deepEqual([...seen].sort(), [4, 5, 6, 7]);
  assert.deepEqual(barOf(R, "same", 9000), barOf(R, "same", 9000));
});
test("a dearer car's line is quicker", () => {
  assert.equal(crossingS(R, 900), 4.2); assert.equal(crossingS(R, 5000), 4.2); assert.equal(crossingS(R, 150000), 1.6); assert.equal(crossingS(R, 2e6), 1.6);
  assert.ok(crossingS(R, 20000) > crossingS(R, 60000));
  assert.ok(crossingS(R, lockOf(R, "home")) > crossingS(R, lockOf(R, "shop")));
  for (const m of Object.keys(R.vehicles.models)) { const v = carValue(R, m, "7ABC123"); assert.ok(v > 0 && v <= R.vehicles.models[m].price); }
});
test("held on the white and let go on the black wins; anything else does not", () => {
  const S = [[0.1, 0.2], [0.4, 0.5], [0.6, 0.7], [0.8, 0.9]];
  assert.deepEqual({ ...judge(R, S, S), pieces: 0 }, { white: 100, black: 100, ok: true, words: "100% on white, 100% on black", pieces: 0 });
  assert.equal(judge(R, S, []).ok, false);
  const all = judge(R, S, [[0, 1]]); assert.equal(all.white, 100); assert.equal(all.black, 0); assert.equal(all.ok, false);
  assert.equal(judge(R, S, S.slice(0, 3)).ok, true, "three of four is 75%");
  assert.equal(judge(R, S, S.slice(0, 2)).ok, false);
  const late = judge(R, S, S.map(([a, b]) => [a + 0.02, b + 0.02])); assert.equal(late.white, 80); assert.ok(late.ok);
  const red = late.pieces.filter((p) => p.white !== p.held); assert.equal(red.length, 8);
  assert.equal(judge(R, S, [["x", 9], [0.5, 0.1], null]).ok, false);
});
