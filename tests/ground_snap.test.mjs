// Feet on what is drawn (docs/ground-snap.mjs): the packing, the lookup and the choosing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SNAP, SNAP_KINDS, chooseHeight, isGroundSurface, needsRedraw, packHeight, texelOf, unpackHeight } from "../docs/ground-snap.mjs";

test("a height survives the picture to well under a millimetre, over the whole range", () => {
  for (const base of [0, 9.4, 120.25, -3]) for (const off of [-31.9, -5, -0.151, 0, 0.0004, 0.19, 7.77, 31.9]) {
    const y = base + off, back = unpackHeight(...packHeight(y, base), base);
    assert.ok(Math.abs(back - y) < 0.0001, `${y} came back ${back}`);
  }
  // Past the range it is held at the range's edge, far outside anyone's window.
  assert.ok(unpackHeight(...packHeight(500, 0), 0) <= SNAP.range_m);
});

test("the texel under a point: east is right, north is up, outside the square is nothing", () => {
  const n = SNAP.size, s = SNAP.span_m;
  assert.deepEqual(texelOf(10, 20, 10, 20), [n / 2, n / 2]);
  assert.deepEqual(texelOf(10 + s / 2 - 0.01, 20, 10, 20), [n - 1, n / 2]);
  // North (-z) is the top of the picture: the top row is the last read back.
  assert.equal(texelOf(10, 20 - s / 2 + 0.01, 10, 20)[1], n - 1);
  assert.equal(texelOf(10, 20 + s / 2 - 0.01, 10, 20)[1], 0);
  assert.equal(texelOf(10 + s, 20, 10, 20), null);
});

test("only a minor adjustment: the highest support within a hand of the rule's height, else the rule's", () => {
  assert.equal(chooseHeight(10, [10.04, 10.02, null]), 10.04, "a pavement slab a little proud");
  assert.equal(chooseHeight(10, [9.93]), 9.93, "a road a little low");
  // A kerb beside the foot: on its top, not half way.
  assert.equal(chooseHeight(10, [10, 10.15, 10]), 10.15);
  // A bridge overhead, a hole, a stale picture, nothing drawn: the rule's height stands.
  assert.equal(chooseHeight(10, [16.2]), 10);
  assert.equal(chooseHeight(10, [9.2, null]), 10);
  assert.equal(chooseHeight(10, []), 10);
  // So it cannot hold anyone up in a fall or pull them down a stair: both are further than the window.
  assert.ok(SNAP.window_m <= 0.3);
});

test("what counts as ground to stand on: the street's surfaces, never paint, roofs, trees or people", () => {
  for (const s of ["road", "walk", "kerb", "yard", "park", "plaza", "terrain", "nature_terrain", "tree_pit|hard_ground", "inferred:grass", "bridge", "median"]) assert.ok(isGroundSurface(s), s);
  for (const s of ["crossing", "marking", "furniture:road_legend", "walk_underlay", "building", "wall", "tile", "tree:street", "car:body", "public_stairs", "furniture:bench", "", undefined]) assert.ok(!isGroundSurface(s), String(s));
  // Stairs, floors, decks and tunnels are the ground rule's own.
  assert.deepEqual([...SNAP_KINDS].sort(), ["pavement", "road", "terrain"]);
});

test("the picture is drawn again when the walker has gone far from its middle, or it is old and they have moved", () => {
  const state = { cx: 0, cz: 0, at: 1000, sx: 0, sz: 0 };
  assert.equal(needsRedraw(null, 0, 0, 0), true);
  assert.equal(needsRedraw(state, 5, 5, 2000), false);
  assert.equal(needsRedraw(state, SNAP.recentre_m + 1, 0, 2000), true);
  // Old, but standing where it was drawn from: nothing is drawn while standing.
  assert.equal(needsRedraw(state, 0.2, 0, 1000 + SNAP.stale_ms + 1), false);
  assert.equal(needsRedraw(state, 2, 0, 1000 + SNAP.stale_ms + 1), true);
});

test("the page stands the walker and the city's people on it, and only on street ground", () => {
  const page = (name) => readFileSync(new URL(`../src/smc/renderer/page/module/${name}`, import.meta.url), "utf8");
  const walk = page("26-rooms-laid-out-as-rooms.js"), loop = page("27-detail-by-zoom-the-city.js"), city = page("30-the-living-city.js");
  assert.ok(walk.includes("kbSnapKinds.has(groundInfo.kind) && !state.indoors"));
  assert.ok(loop.includes("kbGroundSnap.update(avatar.position.x, avatar.position.z, walkerGroundAt(avatar.position.x, avatar.position.z), performance.now());"));
  assert.ok(loop.includes("kbSnapKinds.has(info.kind) ? kbGroundSnap.snap(x, z, info.y) : info.y"));
  assert.ok(city.includes("kbSnappedGroundAt(x, z)"));
  // Shipped with the page's other runtime modules.
  assert.equal(readFileSync(new URL("../src/smc/renderer/pages.py", import.meta.url), "utf8").split('docs / "ground-snap.mjs"').length, 3);
});
