// The break-in bar (docs/city/break-in.mjs): its stripes, its speed by value, how a try is marked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { barOf, carValue, crossingS, judge, lockOf } from "../docs/city/break-in.mjs";
import { forSale, shadeFor } from "../docs/city/cars.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity(), B = R.crime.break_in;

test("bars differ, and each keeps to its numbers", () => {
  const seen = new Set();
  for (let i = 0; i < 400; i += 1) {
    const { stripes } = barOf(R, `t${i}`, i % 2 ? 5000 : 60000); seen.add(stripes.length);
    assert.ok(stripes.length >= 3 && stripes.length <= 7);
    let last = 0;
    for (const [a, b] of stripes) { assert.ok(a > last + 0.02, `${a} after ${last}`); assert.ok(b - a >= B.stripe[0] - 2e-4 && b - a <= Math.max(B.stripe[1], B.least_s[0] / 2.4) + 2e-4); last = b; }
    assert.ok(last < 0.99);
  }
  assert.deepEqual([...seen].sort(), [4, 5, 6, 7]);
  assert.deepEqual(barOf(R, "same", 9000), barOf(R, "same", 9000));
});
test("a dearer car's line is quicker", () => {
  assert.equal(crossingS(R, 900), 4.2); assert.equal(crossingS(R, 5000), 4.2); assert.equal(crossingS(R, 150000), 2.4); assert.equal(crossingS(R, 2e6), 2.4);
  assert.ok(crossingS(R, 20000) > crossingS(R, 60000));
  assert.ok(crossingS(R, lockOf(R, "home")) > crossingS(R, lockOf(R, "shop")));
  for (const m of Object.keys(R.vehicles.models)) { const v = carValue(R, m, "7ABC123"); assert.ok(v > 0 && v <= R.vehicles.models[m].price); }
  // The car itself and not its kind: a dearer body of the same kind is quicker to cross.
  const two = forSale(R), low = two[0], high = two[two.length - 1], of = (c) => carValue(R, c.id.split(".")[0], "7ABC123", shadeFor(c.id));
  assert.ok(of(high) > of(low) * 3 && crossingS(R, of(high)) < crossingS(R, of(low)));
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
//: A hand that is late by about 60 ms and out by 70 more, on every stripe (the same ones each time the test runs).
const shaky = (stripes, cross_s, seed) => { let k = seed * 7919 + 1; const r = () => ((k = (k * 48271) % 2147483647) / 2147483647), n = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r()); return stripes.map(([a, b]) => [a + (0.06 + 0.07 * n()) / cross_s, b + (0.06 + 0.07 * n()) / cross_s]).filter(([a, b]) => b > a); };
test("a practiced hand is forgiven more, and blind tapping is still no way in", () => {
  const A = R.abilities.effects, ease = A.pick_ease.at[1], slow = A.pick_time.at[1];
  for (const value of [2000, 5000, 14000, 30000, 60000, 150000]) {
    let tapped = 0, won = 0; const N = 400;
    for (let i = 0; i < N; i += 1) { const { stripes, cross_s } = barOf(R, `p${value}:${i}`, value), s = cross_s * slow, n = 3 + (i % 4); if (judge(R, stripes, Array.from({ length: n }, (_, q) => [(q + 0.3) / n, (q + 0.75) / n]), s, ease).ok) tapped += 1; if (judge(R, stripes, shaky(stripes, s, i + 1), s, ease).ok) won += 1; }
    assert.ok(tapped / N < 0.45, `${value}: tapped ${tapped} of ${N}`); assert.ok(won / N > 0.95, `${value}: won ${won}`);
  }
});
test("an ordinary hand gets in, at any price; one that does not look does not", () => {
  for (const value of [5000, 30000, 150000]) {
    let won = 0, held = 0, tapped = 0; const N = 200;
    for (let i = 0; i < N; i += 1) {
      const { stripes, cross_s } = barOf(R, `h${value}:${i}`, value); let last = 0;
      for (const [a, b] of stripes) { assert.ok((b - a) * cross_s > B.least_s[0] - 0.005 && (a - last) * cross_s > B.least_s[1] - 0.005, "time to press and to let go"); last = b; }
      if (judge(R, stripes, shaky(stripes, cross_s, i + 1), cross_s).ok) won += 1;
      if (judge(R, stripes, [[0, 1]], cross_s).ok || judge(R, stripes, [], cross_s).ok) held += 1;
      // (Tapped evenly, without looking.)
      if (judge(R, stripes, Array.from({ length: 3 + (i % 4) }, (_, q) => [(q + 0.3) / (3 + (i % 4)), (q + 0.75) / (3 + (i % 4))]), cross_s).ok) tapped += 1;
    }
    assert.ok(won / N > 0.9, `${value}: ${won} of ${N}`); assert.equal(held, 0); assert.ok(tapped / N < 0.35, `${value}: tapped ${tapped} of ${N}`);
  }
});
