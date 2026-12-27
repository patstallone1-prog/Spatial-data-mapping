// Where a storm drain is built (docs/183, waterworks-renderer.mjs placeDrains).
import test from "node:test";
import assert from "node:assert/strict";
import { DRAIN_PLACE, drainForm, placeDrains } from "../docs/waterworks-renderer.mjs";

// A corner at (0, 0): the walk where x > 0 and z > 0, the roads along its two sides. The kerbs run
// out along +x (z = 0) and +z (x = 0).
const kerb = (x, z, reach) => {
  const a = { x: Math.max(0, x), z: 0, nx: 0, nz: 1, ax: 1, az: 0 }, b = { x: 0, z: Math.max(0, z), nx: 1, nz: 0, ax: 0, az: 1 };
  const far = (k) => Math.hypot(k.x - x, k.z - z), k = far(a) <= far(b) ? a : b;
  return far(k) <= reach ? k : null;
};
// (As docs/street-outline.mjs plans it: its kerb as a path, in along one street and out along the other, and its turn.)
const corner = { path: [...Array.from({ length: 19 }, (_, i) => ({ p: [9 - i / 2, 0], n: [0, 1] })), ...Array.from({ length: 18 }, (_, i) => ({ p: [0, (i + 1) / 2], n: [1, 0] }))], turns: [{ x: 0.9, z: 0.9, r: 3 }] };
const onRoad = (x, z) => x < 0 || z < 0;
const place = (drains, more = {}) => placeDrains(drains, { kerb, onRoad, corners: [corner], ...more });

test("a drain mapped in the turn is built beside it, clear of the ramp, in the gutter", () => {
  const clear = (x) => !(x > 3 && x < 6.5);
  const [d] = place([{ x: 1, z: -0.4, form: "curb_grate" }], { clear: (x, z) => (z === 0 ? clear(x) : clear(z)) });
  assert.ok(Math.max(d.x, d.z) >= 6.5 + DRAIN_PLACE.half_m - 1e-9 && Math.max(d.x, d.z) < 9, JSON.stringify(d));
  assert.ok(Math.min(d.x, d.z) === 0);
});

test("of a corner's two gutters the low one is taken, within reason", () => {
  const [d] = place([{ x: 1, z: 1, form: "curb_grate" }], { height: (x, z) => -0.1 * z + 0.1 * x });
  assert.ok(d.z > 3 && d.x === 0, JSON.stringify(d));
  // A drain well along its own block stays where the data has it.
  const [far] = place([{ x: 30, z: 0.6, form: "curb_grate" }], { height: (x) => x * 0.001 });
  assert.ok(Math.abs(far.x - 30) < 1 && far.z === 0);
});

test("two on one kerb are one; one with no kerb in the road, or no whole kerb, is not built", () => {
  const got = place([{ x: 30, z: 0, form: "curb_grate" }, { x: 31, z: -0.5, form: "grate" }, { x: -40, z: -40, form: "curb_grate" }]);
  assert.ok(got[0].kerb && got[1].out === "merged" && got[2].out === "no kerb");
  assert.equal(place([{ x: 30, z: 0, form: "curb_grate" }], { clear: () => false })[0].out, "no room");
});

test("a yard's drain stays in its yard, and one in the road goes to its gutter", () => {
  const [yard, road] = place([{ x: 20, z: 12, form: "round_grate" }, { x: 20, z: -3, form: "round_grate" }]);
  assert.deepEqual([yard.x, yard.z, yard.kerb], [20, 12, null]);
  assert.ok(road.kerb && road.z === 0 && road.form === "curb_grate");
});

test("the type goes by the kerb there", () => {
  assert.equal(drainForm("curb_opening", { box: false }), "grate");
  assert.equal(drainForm("curb_opening", { grade: 0.08 }), "curb_grate");
  assert.equal(drainForm("curb_opening", { grade: 0.01 }), "curb_opening");
});
