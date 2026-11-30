// Islands laid as whole shapes (module 16, joinIslandShapes): shards near each other are one
// island, slivers go, a bike lane through one is a channel, and an island nothing was done to is
// its own ring exactly.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const M16 = readFileSync(new URL("../src/smc/renderer/page/module/16-the-rest-of-the-roadway.js", import.meta.url), "utf8");
const a = M16.indexOf("const ISLAND_JOIN_M"), b = M16.indexOf("const officialIslandsLaid");
assert.ok(a > 0 && b > a);
const joinIslandShapes = new Function(`${M16.slice(a, b)}\nreturn joinIslandShapes;`)();
const box = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const area = (ring) => Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const inside = (x, z, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };

test("an island nothing is done to is its own ring", () => {
  const ring = box(0, 0, 6, 3), far = box(40, 0, 44, 3);
  const out = joinIslandShapes([{ ring, out: null }, { ring: far, out: null }]);
  assert.equal(out.rings.length, 2);
  assert.ok(out.rings.includes(ring) && out.rings.includes(far));
  assert.equal(out.joined, 0);
  assert.equal(out.changed.length, 0);
});

test("shards a step apart are one island; a lane's width apart they stay two", () => {
  const near = joinIslandShapes([{ ring: box(0, 0, 5, 3), out: null }, { ring: box(6.5, 0, 11, 3), out: null }]);
  assert.equal(near.rings.length, 1);
  assert.equal(near.joined, 1);
  assert.ok(Math.abs(area(near.rings[0]) - 33) < 3, `one shape of both and the gap: ${area(near.rings[0])}`);
  assert.ok(inside(5.75, 1.5, near.rings[0]), "the gap is concrete");
  const apart = joinIslandShapes([{ ring: box(0, 0, 5, 3), out: null }, { ring: box(8.5, 0, 13, 3), out: null }]);
  assert.equal(apart.rings.length, 2);
  assert.equal(apart.joined, 0);
});

test("what is cut from an island leaves a clean edge, and no sliver", () => {
  // The road takes everything east of x = 6 but a 0.4 m strip along the top.
  const out = joinIslandShapes([{ ring: box(0, 0, 12, 4), out: (x, z) => x > 6 && z > 0.4 }]);
  assert.equal(out.rings.length, 1);
  const ring = out.rings[0];
  assert.ok(Math.abs(area(ring) - 24) < 2.5, `the west half: ${area(ring)}`);
  assert.ok(ring.every(([x]) => x < 6.6), "the strip along the road is gone");
  assert.ok(ring.length <= 8, `a plain outline: ${ring.length} points`);
  assert.ok(out.slivers > 0);
});

test("a narrow bite cut out of an island is closed again", () => {
  const out = joinIslandShapes([{ ring: box(0, 0, 10, 4), out: (x) => x > 4 && x < 5.5 }]);
  assert.equal(out.rings.length, 1);
  assert.ok(inside(4.75, 2, out.rings[0]));
  assert.ok(out.filled_m2 > 4);
});

test("a crossing's pad beside an island is joined to it; alone it is nothing", () => {
  const pad = { ring: box(6.2, 1, 7.4, 2), out: null, seed: true };
  const joined = joinIslandShapes([{ ring: box(0, 0, 5, 3), out: null }, pad]);
  assert.equal(joined.rings.length, 1);
  assert.ok(inside(6.8, 1.5, joined.rings[0]), "the island reaches under the pad");
  const alone = joinIslandShapes([pad]);
  assert.equal(alone.rings.length, 0);
  const far = joinIslandShapes([{ ring: box(0, 0, 5, 3), out: null }, { ring: box(9, 1, 10.2, 2), out: null, seed: true }]);
  assert.equal(far.rings.length, 1);
  assert.equal(far.changed.length, 0);
});

test("a bike lane through an island is a channel of its own width, an island either side", () => {
  const lane = (x) => Math.abs(x - 8) < 0.9;
  const out = joinIslandShapes([{ ring: box(0, 0, 16, 4), out: null }], { channel: lane });
  assert.equal(out.rings.length, 2);
  assert.equal(out.channels.length, 1);
  const ch = out.channels[0], xs = ch.map((p) => p[0]);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 1.8) < 0.3, "the lane's width kept");
  assert.ok(out.rings.every((r) => !inside(8, 2, r)));
  // A lane that misses the island leaves it alone.
  const miss = joinIslandShapes([{ ring: box(0, 0, 16, 4), out: null }], { channel: (x) => x > 30 });
  assert.equal(miss.channels.length, 0);
  assert.equal(miss.changed.length, 0);
});
