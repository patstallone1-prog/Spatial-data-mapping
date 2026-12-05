// The one island builder (module 15, docs/98): one to three shapes of fewer than ten sides, each
// sharing a whole side with another, holding every crossing pad and pole.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const M15 = readFileSync(new URL("../src/smc/renderer/page/module/15-interchanges-every-deck-s-height.js", import.meta.url), "utf8");
const a = M15.indexOf("//: ---- island shapes (pure) ----"), b = M15.indexOf("//: ---- island shapes end ----");
assert.ok(a > 0 && b > a, "the pure island-shape block is marked");
const K = new Function(`${M15.slice(a, b)}\nreturn { ISLAND_BUILD, kbIslandsFrom, kbIslandShapes, kbSplit, kbSharesSides, kbRingSimple, kbRingArea, kbInRing, kbOffNose, kbRingNearest };`)();
const B = K.ISLAND_BUILD;

const box = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const area = (r) => Math.abs(K.kbRingArea(r));
//: A staircase outline, as the aerial trace gives one: a strip along a gentle curve.
function curvedStrip(len, width, bend, step = 0.25) {
  const left = [], right = [];
  for (let s = 0; s <= len; s += step) {
    const c = bend * Math.sin((Math.PI * s) / len);
    left.push([s, c - width / 2 + (Math.round(s / step) % 2) * 0.12]);
    right.push([s, c + width / 2 - (Math.round(s / step) % 3) * 0.1]);
  }
  return left.concat(right.reverse());
}
function check(islands, { pads = [], poles = [] } = {}) {
  for (const isl of islands) {
    assert.ok(isl.shapes.length >= 1 && isl.shapes.length <= B.shapes_max, `1-3 shapes, got ${isl.shapes.length}`);
    for (const s of isl.shapes) {
      assert.ok(s.length >= 3 && s.length <= B.sides_max, `under ten sides a shape, got ${s.length}`);
      assert.ok(K.kbRingSimple(s), "each shape is a simple ring");
    }
    assert.ok(K.kbSharesSides(isl.shapes, B.shared_side_min_m), "every shape shares a whole side with another");
  }
  const on = (x, z) => islands.some((i) => i.shapes.some((s) => K.kbInRing(x, z, s)));
  for (const p of pads) {
    let cx = 0, cz = 0; for (const [x, z] of p) { cx += x; cz += z; } cx /= 4; cz /= 4;
    for (const [x, z] of p) assert.ok(on(cx + (x - cx) * 0.8, cz + (z - cz) * 0.8), `pad corner ${x},${z} on the island`);
  }
  for (const [x, z] of poles) assert.ok(on(x, z), `pole ${x},${z} on the island`);
}

test("a plain refuge is one shape of a few sides", () => {
  const out = K.kbIslandsFrom([{ kind: "ring", ring: box(0, 0, 6, 2.5) }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].shapes.length, 1);
  assert.ok(out[0].shapes[0].length <= 5, `a rectangle stays about four sides (${out[0].shapes[0].length})`);
  assert.ok(Math.abs(area(out[0].shapes[0]) - 15) < 2.5);
  check(out);
});

test("a traced staircase triangle comes out as one clean shape under ten sides", () => {
  const tri = [];
  for (let s = 0; s <= 20; s += 0.25) tri.push([s, (s / 20) * 6 + (Math.round(s * 4) % 2) * 0.2]);
  tri.push([20, 0]);
  const out = K.kbIslandsFrom([{ kind: "ring", ring: tri.map(([x, z]) => [x, z]).concat([[0, 0]]).slice(0, -1) }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].shapes.length, 1);
  check(out);
});

test("pieces a step apart are one island; a lane apart they stay two", () => {
  const one = K.kbIslandsFrom([{ kind: "ring", ring: box(0, 0, 8, 2) }, { kind: "ring", ring: box(9.2, 0, 16, 2) }]);
  assert.equal(one.length, 1, "a 1.2 m gap is closed");
  check(one);
  const two = K.kbIslandsFrom([{ kind: "ring", ring: box(0, 0, 8, 2) }, { kind: "ring", ring: box(12, 0, 20, 2) }]);
  assert.equal(two.length, 2, "a 4 m gap is a lane");
  check(two);
});

test("a crossing's pads and a light are held inside, the island grown out to them", () => {
  // A wedge too short for the crossing beyond its tip; the pad 1.5 m past its end, and a light in
  // the road just off its side.
  const wedge = [[0, 0], [10, 0.6], [10, 2.4], [0, 3]];
  const pad = [[10.4, 0.9], [11.3, 0.9], [11.3, 2.4], [10.4, 2.4]];
  const pole = [4, -0.7], disc = Array.from({ length: 8 }, (_, k) => [pole[0] + Math.cos(k * Math.PI / 4) * 0.35, pole[1] + Math.sin(k * Math.PI / 4) * 0.35]);
  const out = K.kbIslandsFrom([
    { kind: "ring", ring: wedge },
    { kind: "pad", ring: pad, anchor: [10, 1.6] },
    { kind: "pole", ring: disc, anchor: [4, 0.24] },
  ]);
  assert.equal(out.length, 1);
  check(out, { pads: [pad], poles: [pole] });
});

test("a long bent median is one to three shapes, each under ten sides, each sharing a whole side", () => {
  const out = K.kbIslandsFrom([{ kind: "ring", ring: curvedStrip(90, 1.8, 6) }]);
  assert.equal(out.length, 1);
  check(out);
  assert.ok(out[0].fit >= 0.6, `it still covers the median (${out[0].fit})`);
});

test("an L-shaped refuge keeps its corners", () => {
  const L = [[0, 0], [8, 0], [8, 2], [2, 2], [2, 7], [0, 7]];
  const out = K.kbIslandsFrom([{ kind: "ring", ring: L }]);
  assert.equal(out.length, 1);
  check(out);
  assert.ok(out[0].fit >= B.fit_one, `fits (${out[0].fit})`);
});

test("a split's pieces share their cut as a whole side, never a point", () => {
  // A comb-like outline no nine-sided shape can follow.
  const r = [[0, 0], [30, 0], [30, 2], [26, 2], [26, 6], [22, 6], [22, 2], [16, 2], [16, 7], [12, 7], [12, 2], [6, 2], [6, 6], [2, 6], [2, 2], [0, 2]];
  const pieces = K.kbSplit(r);
  assert.ok(pieces && pieces.length >= 2 && pieces.length <= 3, "two or three pieces");
  for (const p of pieces) assert.ok(p.length <= B.sides_max);
  assert.ok(K.kbSharesSides(pieces, B.shared_side_min_m));
  const total = pieces.reduce((s, p) => s + area(p), 0);
  assert.ok(Math.abs(total - area(r)) < 1e-6, "the pieces tile the outline");
});

test("a sign post in the road beside an island's long side: the island grows on that side to hold it", () => {
  const ring = box(0, 0, 20, 2.4);
  const post = [8, 3.1];   // 0.7 m off the kerb, in the road
  assert.equal(K.kbOffNose(post[0], post[1], ring, B), null, "a long side is no nose: the island grows");
  const r = B.pole_clear_m, disc = Array.from({ length: 8 }, (_, k) => [post[0] + Math.cos(k * Math.PI / 4) * r, post[1] + Math.sin(k * Math.PI / 4) * r]);
  const islands = K.kbIslandsFrom([{ kind: "ring", ring }, { kind: "pole", ring: disc, anchor: K.kbRingNearest(post[0], post[1], ring) }], B);
  check(islands, { poles: [post] });
  // Only that side grew: the far side is where it was.
  const far = islands[0].shapes.flat().reduce((m, p) => Math.min(m, p[1]), Infinity);
  assert.ok(far > -0.3, `far side at ${far}`);
});

test("a sign post off a sharp nose is moved onto the nose, not drawn out into a spike", () => {
  const ring = [[0, 0], [12, 1.2], [0, 2.4]];   // a long narrow wedge, its nose at (12, 1.2)
  const moved = K.kbOffNose(13.0, 1.25, ring, B);
  assert.ok(moved, "a post beyond the nose is moved");
  assert.ok(K.kbInRing(moved[0], moved[1], ring), "onto the island");
  assert.ok(Math.hypot(moved[0] - 12, moved[1] - 1.2) < 6, "on the nose, not across the island");
});
