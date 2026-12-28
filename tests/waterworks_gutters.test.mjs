// A gutter is one straight strip along a block (docs/waterworks-renderer.mjs): on the kerb's
// real line, its small breaks closed, its scraps left out.
import assert from "node:assert/strict";
import test from "node:test";
import { GUTTER_JOIN, gutterRuns, joinStrips, kerbBlocks, kerbOffset } from "../docs/waterworks-renderer.mjs";

test("pieces of one street that go straight on are one block; a corner or a change of width begins another", () => {
  const segs = [[0, 0, 40, 0, 5], [40, 0, 80, 0.5, 5], [80, 0.5, 120, 0.5, 5], [120, 0.5, 120, 60, 5], [300, 0, 340, 0, 5], [340, 0, 380, 0, 8]];
  const blocks = kerbBlocks(segs);
  assert.deepEqual(blocks.map((b) => b.length), [3, 1, 1, 1]);
});

test("the kerb is found where the roadway stops, to a tenth of a metre, and not at a junction's mouth", () => {
  for (const edge of [3.4, 5.0, 6.35, 7.2]) assert.ok(Math.abs(kerbOffset((o) => o < edge, 5) - edge) <= 0.1, `kerb at ${edge}`);
  assert.equal(kerbOffset(() => true, 5), null, "roadway all the way out: a junction");
  assert.equal(kerbOffset(() => false, 5), null, "no roadway");
});

test("a driveway's break is closed, a junction's is not, and a scrap is not a gutter", () => {
  const run = (s) => gutterRuns([...s].map((c) => c === "#")).map((k) => (k ? "#" : ".")).join("");
  assert.equal(run("########...#####.######"), "#######################");
  assert.equal(run("######..............######"), "######..............######", "fourteen metres open: a street's mouth");
  assert.equal(run("...##...........#######"), "................#######", "two metres of pan on its own");
  assert.equal(run("....######"), "....######", "nothing is added before the first kerb or after the last");
});

test("along a kerb that wobbles the pan is laid on one line: what was thirty pieces is one", () => {
  // The drawn kerb stands 5.0 to 5.6 m out, in and out every few metres; the nominal half is 5.
  const edgeAt = (t) => 5.3 + 0.3 * Math.sin(t * 1.7);
  const found = [];
  for (let t = 1.5; t < 100; t += 3) found.push(kerbOffset((o) => o < edgeAt(t), 5));
  found.sort((a, b) => a - b);
  const out = found[Math.floor(found.length / 2)];
  assert.ok(Math.abs(out - 5.3) < 0.2, `the middle of them: ${out}`);
  // As it was: kept only where the roadway stopped within 0.35 m of the nominal line.
  const before = [], after = [];
  for (let t = 0; t <= 100; t += 1) { before.push(!(5.35 < edgeAt(t))); after.push(!(out + 0.45 < edgeAt(t)) && out - 0.6 < edgeAt(t)); }
  const pieces = (flags) => flags.reduce((n, k, i) => n + (k && !flags[i - 1] ? 1 : 0), 0);
  assert.ok(pieces(before) > 10, `${pieces(before)} pieces before`);
  assert.equal(pieces(gutterRuns(after)), 1);
});

//: A square block, 60 m a side, its corners rounded to 4 m, road all round it: how far out of it a point is.
const HALF = 30, ROUND = 4;
const outOf = (x, z) => { const a = Math.abs(x) - (HALF - ROUND), b = Math.abs(z) - (HALF - ROUND); return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - ROUND; };
const road = (x, z) => { const d = outOf(x, z); return d > 0 && d < 9; };
const edge = (x, z, nx, nz) => { let best = null; for (let o = -GUTTER_JOIN.edge_m; o <= GUTTER_JOIN.edge_m; o += 0.02) if (road(x + nx * o, z + nz * o) && !road(x + nx * (o + 0.02), z + nz * (o + 0.02)) && (best === null || Math.abs(o) < Math.abs(best))) best = o; return best; };
//: Each street's side as it is laid: straight, stopping ``short`` of the corner, some of them the other way round.
const sides = (short) => [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([ox, oz], k) => {
  const run = []; for (let t = -HALF + short; t <= HALF - short + 1e-9; t += 1) run.push({ ex: ox * HALF - oz * t, ez: oz * HALF + ox * t, nx: -ox, nz: -oz, wide: 0.2 });
  return k % 2 ? run.reverse() : run;
});

test("the strip goes round a block in one piece, on the kerb, with no hard corner in it", () => {
  for (const short of [4, 7]) {
    const chains = joinStrips(sides(short), edge);
    assert.equal(chains.length, 1); assert.equal(chains[0].closed, true);
    const s = chains[0].samples, n = s.length;
    for (let i = 0; i < n; i += 1) {
      const a = s[(i + n - 1) % n], b = s[i], c = s[(i + 1) % n];
      assert.ok(Math.abs(outOf(b.ex, b.ez)) < 0.2, `on the kerb: ${outOf(b.ex, b.ez)}`);
      const u = [b.ex - a.ex, b.ez - a.ez], v = [c.ex - b.ex, c.ez - b.ez];
      assert.ok(Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])) < 0.45, "no hard corner");
      assert.ok(outOf(b.ex + b.nx * 0.5, b.ez + b.nz * 0.5) < 0, "the walk on its one hand all the way round");
      assert.ok(Math.hypot(u[0], u[1]) < 1.6, "no gap");
    }
  }
});

test("a corner whose streets' strips cross is one round turn, and the strip never goes over a street to another block", () => {
  // Two strips drawn on to the corner itself, where a street's own line has no curve in it.
  const chains = joinStrips(sides(0), () => null);
  assert.equal(chains.length, 1);
  // Two blocks either side of a 9 m street: each its own.
  const over = [sides(5), sides(5).map((r) => r.map((s) => ({ ...s, ex: s.ex + 2 * HALF + 9 })))].flat(), x = 2 * HALF + 9;
  const two = joinStrips(over, (px, pz, nx, nz) => (px > HALF + 4.5 ? edge(px - x, pz, nx, nz) : edge(px, pz, nx, nz)));
  assert.equal(two.length, 2);
  for (const c of two) { assert.ok(c.closed); const side = Math.sign(c.samples[0].ex - (HALF + 4.5)); assert.ok(c.samples.every((s) => Math.sign(s.ex - (HALF + 4.5)) === side)); }
  // Across a street's mouth, where the road does not stop between two ends, nothing is laid.
  const along = (from) => Array.from({ length: 20 }, (_, i) => ({ ex: from + i, ez: 0, nx: 0, nz: 1, wide: 0.2 }));
  assert.equal(joinStrips([along(0), along(30)], () => null).length, 2);
});
