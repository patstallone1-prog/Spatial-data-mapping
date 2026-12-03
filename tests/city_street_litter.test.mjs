// Litter where a street gathers it (docs/city/street-litter.mjs): at the drain mouths nearly
// always, in the gutter's sags often, against posts, trees and walls now and then, and a scrap
// along the plain gutter rarely -- the same every visit, and never inside a building.
import assert from "node:assert/strict";
import { test } from "node:test";

import { LITTER, LITTER_KINDS, fillAfter, litterAt, seedAt, sitesInTile } from "../docs/city/street-litter.mjs";

// A straight street along x: its kerb at z = 5 (the pavement beyond, z > 5), a sag in the gutter
// at x = 12, a drain at x = 40, a pole at x = 60, a tree at x = 80 and buildings from z = 9.
const env = {
  kerb: (x, z, reach) => (Math.abs(z - 5) <= reach ? { x, z: 5, nx: 0, nz: 1, ax: 1, az: 0 } : null),
  drains: (x, z, r) => [{ x: 40, z: 4.8, kind: "drain" }, { x: 41, z: 2, kind: "lid" }].filter((d) => Math.hypot(d.x - x, d.z - z) <= r),
  ground: (x) => -0.04 * Math.exp(-((x - 12) ** 2) / 2),
  post: (x, z, r) => Math.hypot(x - 60, z - 5.4) < r,
  trees: (x, z, r) => [{ x: 80, z: 6 }].filter((t) => Math.hypot(t.x - x, t.z - z) <= r),
  building: (x, z) => z >= 9,
};
const sitesAlong = (n = 6) => Array.from({ length: n }, (_, i) => sitesInTile(i, 0, env)).flat();

test("the street's sites: the drain, the gutter's sag, the post's foot, the tree's well, the wall's foot and the plain gutter", () => {
  const sites = sitesAlong();
  const kinds = (k) => sites.filter((s) => s.kind === k);
  assert.equal(kinds("drain").length, 1, "a drain (a manhole lid is no gutter mouth)");
  assert.ok(kinds("low").length >= 1 && kinds("low").every((s) => Math.abs(s.x - 12) < 2), "the sag");
  assert.equal(kinds("post").length, 1);
  assert.equal(kinds("tree").length, 1);
  assert.ok(kinds("wall").length > 10 && kinds("wall").every((s) => s.z > 8 && s.z < 9), "at the foot of the wall, outside it");
  assert.ok(kinds("gutter").every((s) => s.z < 5 && s.z > 4.5), "in the gutter, by the kerb");
  // None of the gutter's places is next to the drain (the drain's own litter is there).
  assert.ok(!sites.some((s) => (s.kind === "gutter" || s.kind === "low") && Math.hypot(s.x - 40, s.z - 4.8) < 2.5));
  // A place on the kerb once, not again from the next point of the grid.
  const g = kinds("gutter").map((s) => s.x).sort((a, b) => a - b);
  for (let i = 1; i < g.length; i += 1) assert.ok(g[i] - g[i - 1] >= LITTER.same_m);
  // The same places every visit.
  assert.deepEqual(sitesAlong(), sites);
});

test("drains nearly always have something, the plain gutter seldom; most of a kerb is clean", () => {
  const rate = (kind) => {
    let hit = 0;
    for (let k = 0; k < 2000; k += 1) { const r = litterAt({ x: k, z: 0, kind, ax: 1, az: 0, nx: 0, nz: 1, seed: seedAt(k * 1.7, k * 0.3, 9) }); if (r.pieces.length || r.grime) hit += 1; }
    return hit / 2000;
  };
  const drain = rate("drain"), low = rate("low"), post = rate("post"), gutter = rate("gutter");
  assert.ok(drain > 0.75, `drains ${drain}`);
  assert.ok(low > 0.4 && low < drain, `sags ${low}`);
  assert.ok(post > 0.15 && post < low, `posts ${post}`);
  assert.ok(gutter < 0.08, `plain gutter ${gutter}`);
});

test("what lies there: kinds as common as they are, never inside a building, the gutter's along it", () => {
  const seen = {};
  for (let k = 0; k < 3000; k += 1) {
    const site = { x: 10, z: 4.7, kind: "drain", ax: 1, az: 0, nx: 0, nz: 1, seed: seedAt(k, 3, 7) };
    const r = litterAt(site, { solid: (x, z) => z > 5.0 });
    for (const p of r.pieces) {
      seen[p.kind] = (seen[p.kind] || 0) + 1;
      assert.ok(p.z <= 5.0, "not inside the solid");
      assert.ok(Math.abs(p.z - site.z) < 0.3 && Math.abs(p.x - site.x) <= 0.91, "strung along the gutter, not out in the road");
      assert.ok(p.size > 0.01 && p.size < 0.3);
    }
    if (r.grime) { assert.ok(r.grime.long > r.grime.wide, "silt lies in a streak along the gutter"); assert.ok(Math.abs(r.grime.turn - Math.PI / 2) < 1e-9); }
  }
  for (const K of LITTER_KINDS) assert.ok(seen[K.kind] > 0, K.kind);
  assert.ok(seen.paper > seen.cardboard);
  // The same litter every visit.
  const site = { x: 3, z: 4, kind: "low", ax: 0, az: 1, nx: 1, nz: 0, seed: 12345 };
  assert.deepEqual(litterAt(site), litterAt(site));
});

test("swept: the gutter's litter gone just after the sweeper and back over the days after, the same pieces", () => {
  assert.equal(fillAfter(null), 1);
  assert.ok(fillAfter(0) < 0.1 && fillAfter(LITTER.regrow_days) === 1 && fillAfter(4) > fillAfter(2));
  let full = 0, after = 0, half = 0;
  for (let k = 0; k < 400; k += 1) {
    const site = { x: k * 3, z: 5, kind: "drain", ax: 1, az: 0, nx: 0, nz: 1, seed: seedAt(k * 3, 5, 9) };
    const a = litterAt(site), b = litterAt(site, { fill: fillAfter(0) }), c = litterAt(site, { fill: fillAfter(4) });
    full += a.pieces.length; after += b.pieces.length; half += c.pieces.length;
    // What is there part way back is some of what is there in full, where it lay.
    for (const p of c.pieces) assert.ok(a.pieces.some((q) => q.x === p.x && q.z === p.z && q.kind === p.kind));
  }
  assert.ok(after < full * 0.12 && half > after && half < full, `${full} ${half} ${after}`);
  assert.deepEqual(LITTER.swept_kinds, ["drain", "low", "gutter"]);
});
