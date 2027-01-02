// The break-in bar (docs/city/break-in.mjs): its stripes, its speed by value, how a try is marked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { barOf, carValue, corrected, crossingS, graceS, judge, lockOf, marksOf } from "../docs/city/break-in.mjs";
import { forSale, shadeFor } from "../docs/city/cars.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity(), B = R.crime.break_in;

test("bars differ, and each keeps to its numbers", () => {
  const seen = new Set();
  for (let i = 0; i < 400; i += 1) {
    const { stripes } = barOf(R, `t${i}`, i % 2 ? 5000 : 60000); seen.add(stripes.length);
    assert.ok(stripes.length >= 4 && stripes.length <= 7);
    let last = 0;
    for (const [a, b] of stripes) { assert.ok(a > last + 0.02, `${a} after ${last}`); assert.ok(b - a >= B.stripe[0] - 2e-4 && b - a <= B.stripe[1] + 2e-4); last = b; }
    assert.ok(last < 0.99);
  }
  assert.deepEqual([...seen].sort(), [4, 5, 6, 7]);
  assert.deepEqual(barOf(R, "same", 9000), barOf(R, "same", 9000));
});
test("a dearer car's line is quicker", () => {
  assert.equal(crossingS(R, 900), 4.67); assert.equal(crossingS(R, 5000), 4.67); assert.equal(crossingS(R, 150000), 2.2); assert.equal(crossingS(R, 2e6), 2.2);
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
//: How often a hand gets in with one try: late by ``lag`` s and out by ``sd`` more at each press and each letting go, which it cannot do in under 75 ms.
//: FIRST: somebody's first locks. ORDINARY: 60 ms late (20 of eye and hand, the rest the screen and the keys), out by 70. At 1.3.0's bar this hand got into a car
//: of 20,000 one time in seven, which the owner called impossible; that is what it is measured by. PRACTICED: it has the rhythm of it.
const FIRST = [0.08, 0.09], ORDINARY = [0.06, 0.07], PRACTICED = [0.03, 0.045];
const rate = (value, [lag, sd], { ease = 1, slow = 1, N = 1500, grace = true } = {}) => {
  let k = 7, won = 0; const r = () => ((k = (k * 48271) % 2147483647) / 2147483647), n = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
  for (let i = 0; i < N; i += 1) {
    const { stripes, cross_s } = barOf(R, `h${value}:${i}`, value), T = cross_s * slow, by = lag + 0.02 * n(), holds = []; let last = -1;
    for (const [a, b] of stripes) { const p = Math.max(last + 0.07, a * T + by + sd * n()), q = Math.max(p + 0.075, b * T + by + sd * n()); last = q; holds.push([p / T, q / T]); }
    if (judge(R, stripes, holds, T, grace ? graceS(R, value, ease) : 0).ok) won += 1;
  }
  return (100 * won) / N;
};
test("a press or a letting go as far off an edge as the grace, early or late, was on it, and no more than that", () => {
  const S = [[0.1, 0.2], [0.4, 0.5], [0.7, 0.8]], T = 2, g = 0.12 / T, ok = (d) => judge(R, S, S.map(([a, b]) => [a + d / T, b + d / T]), T, 0.12);
  for (const d of [-0.119, -0.05, 0.05, 0.119]) assert.equal(ok(d).white, 100, `${d}`);
  for (const d of [-0.13, 0.13]) assert.ok(ok(d).white < 50 && !ok(d).ok, `${d}`);
  assert.deepEqual(corrected(S, [[0.3, 0.33]], g), [[0.3, 0.33]], "held on the black it stays so");
  assert.equal(B.pad_s ?? B.lag_s ?? B.least_s, undefined);
});
test("green and red are settled as the bar fills, that far behind the line, and are never another color after", () => {
  let k = 3; const r = () => ((k = (k * 48271) % 2147483647) / 2147483647), at = (pieces, x) => { const p = pieces.find((q) => x > q.from && x <= q.to); return p && `${p.white}${p.held}`; };
  for (let i = 0; i < 300; i += 1) {
    const { stripes, cross_s } = barOf(R, `s${i}`, [3000, 20000, 150000][i % 3]), g = graceS(R, [3000, 20000, 150000][i % 3]) / cross_s, keys = []; let t = r() * 0.1;
    while (t < 1) { const down = t; t += 0.02 + r() * 0.15; keys.push([down, Math.min(1, t)]); t += 0.01 + r() * 0.15; }
    const end = marksOf(stripes, corrected(stripes, keys, g)).pieces;
    for (let line = g; line < 1 + g; line += 0.013) {
      const till = keys.filter(([a]) => a < line).map(([a, b]) => [a, Math.min(b, line)]), seen = marksOf(stripes, corrected(stripes, till, g)).pieces;
      for (let x = 0.0049; x < Math.min(1, line - g); x += 0.0101) assert.equal(at(seen, x), at(end, x), `try ${i}, line ${line}, ${x}`);
    }
  }
});
test("the owner's marks: one try of an ordinary hand opens a used car six times in ten, a dear new one 35 in a hundred, and between them by the price", () => {
  // (60 up to 20,000, evenly down to 35 at 80,000, and that above.)
  let last = 100;
  for (const value of [3300, 5000, 9500, 14000, 20000, 30000, 40000, 50000, 63000, 79000, 90000, 122000]) {
    const want = 60 - 25 * Math.min(1, Math.max(0, (value - 20000) / 60000)), is = rate(value, ORDINARY, { N: 4000 });
    assert.ok(Math.abs(is - want) < 5, `${value}: ${is}, wanted ${want}`); assert.ok(is < last + 2.5, `${value}: no easier than a cheaper one`); last = is;
    // (A first hand is clearly worse and not without hope, a practiced one clearly better.)
    const first = rate(value, FIRST), good = rate(value, PRACTICED); assert.ok(first < is - 15 && first > 10, `${value}: first ${first}`); assert.ok(good > is + 25 && good > 85, `${value}: practiced ${good}`);
    assert.ok(rate(value, ORDINARY, { grace: false }) < is - 15, `${value}: the grace is what helps`);
  }
});
test("blind tapping opens less than half of what an honest try does, at every price we sell and for a practiced hand too", () => {
  const A = R.abilities.effects;
  for (const [ease, slow] of [[1, 1], [A.pick_ease.at[1], A.pick_time.at[1]]]) for (const value of [3000, 14000, 40000, 63000, 79000, 90000, 122000]) {
    const honest = rate(value, ORDINARY, { ease, slow });
    for (const n of [3, 4, 5, 6, 8, 12]) {
      let won = 0; const N = 600;
      for (let i = 0; i < N; i += 1) { const { stripes, cross_s } = barOf(R, `t${value}:${i}`, value); if (judge(R, stripes, Array.from({ length: n }, (_, q) => [(q + 0.3) / n, (q + 0.75) / n]), cross_s * slow, graceS(R, value, ease)).ok) won += 1; }
      assert.ok((100 * won) / N < honest / 2, `${value}, ${n} taps, ease ${ease}: ${won} of ${N}, honest ${honest}`);
    }
  }
});
