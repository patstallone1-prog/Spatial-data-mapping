// The street doors as they go to Unreal (tools/unreal/doors.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { doorRow, doorState, frontLeaves, holdsYou, intoLeaf, leafYaw, splitLeaf, swingSign, woodKey } from "../tools/unreal/doors.mjs";

const apply = (m, [x, y, z]) => [0, 1, 2].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);
const near = (a, b, e = 1e-9) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < e, `${a} is not ${b}`));

test("a leaf's own frame has its hinge at nought, x along it and y up", () => {
  const u = [0.6, 0.8], at = [100, 5, -40], m = intoLeaf(at, u, 1.2);
  near(apply(m, at), [0, 0, 0]);
  near(apply(m, [at[0] + u[0] * 1.2, at[1] + 2, at[2] + u[1] * 1.2]), [1, 2, 0], 1e-9);
  // Off its face is z, unscaled, and the frame is not a mirror of the world's.
  near(apply(m, [at[0] - u[1] * 0.05, at[1], at[2] + u[0] * 0.05]), [0, 0, 0.05], 1e-9);
  const det = m[0] * 1.2 * m[10] - m[2] * m[8] * 1.2;
  assert.ok(det > 0);
});

test("a door swings into the house whichever way round it is hung", () => {
  for (const [u, n] of [[[1, 0], [0, 1]], [[1, 0], [0, -1]], [[-0.6, 0.8], [0.8, 0.6]], [[-0.6, 0.8], [-0.8, -0.6]]]) {
    const yaw = (leafYaw(u) + swingSign(u, n) * 85) * Math.PI / 180;
    assert.ok(Math.cos(yaw) * n[0] + Math.sin(yaw) * n[1] > 0.99, `${u} ${n}`);
  }
});

test("a door says why it does not open", () => {
  assert.equal(doorState({ atGrade: false, rooms: true, cut: true }), "opens");
  assert.equal(doorState({ atGrade: true, rooms: true, cut: true }), "at_grade");
  assert.equal(doorState({ atGrade: false, rooms: false, cut: true }), "no_rooms");
  assert.equal(doorState({ atGrade: false, rooms: true, cut: false }), "no_way");
});

test("made doors of a kind and finish share one leaf", () => {
  assert.equal(woodKey({ kind: "plank", finish: 0x25423a }), "wood_plank_25423a");
  assert.equal(woodKey({ kind: "plank", finish: 0x00423a }), "wood_plank_00423a");
  assert.equal(woodKey({}), null);
});

test("a shop's drawn door is the pair of leaves nearest its doorway", () => {
  const leaf = (x, way, centre, extra = {}) => ({ hinge: [x, 0, 0], along: [way, 0], out: [0, -1], centre, w: 0.9, width: 1.8, h: 2.2, leaves: 2, ...extra });
  const front = { x: 10, y: 3, z: 20, leaves: [leaf(-0.9, 1, 0), leaf(0.9, -1, 0), leaf(5, 1, 5.9), leaf(6.8, -1, 5.9)] };
  const door = { cx: 10.05, cz: 20.1, nx: 0, nz: 1, ux: 1, uz: 0 };
  const got = frontLeaves(door, [front]);
  assert.deepEqual(got.map((g) => g.at), [[9.1, 3, 20], [10.9, 3, 20]]);
  // Not a door that faces the other way, nor one too far along.
  assert.equal(frontLeaves({ ...door, nz: -1 }, [front]).length, 0);
  assert.equal(frontLeaves({ ...door, cx: 30 }, [front]).length, 0);
});

test("a door's row has its middle, its width and each leaf's place", () => {
  const door = { nx: 0, nz: 1 };
  const row = doorRow({ id: "7/0", building: 7, kind: "shop", state: "opens", door, floorY: 3,
    leaves: [{ key: "a", at: [9.1, 3, 20], u: [1, 0], w: 0.9 }, { key: "b", at: [10.9, 3, 20], u: [-1, 0], w: 0.9, sliding: true }] });
  assert.deepEqual(row.at, [10, 3, 20]);
  assert.equal(row.width, 1.8);
  assert.deepEqual(row.leaves.map((l) => [l.yaw, l.swing, Boolean(l.sliding)]), [[0, 1, false], [180, -1, true]]);
});

test("a leaf's triangles are told from the rest of its front", () => {
  assert.deepEqual(splitLeaf([[3, 3], [9, 3]], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), { leaf: [3, 9], rest: [0, 6] });
});

test("floors and walls hold you up; a chair, a rug and a lamp do not shut you in", () => {
  for (const s of ["interior", "subfloor", "ceiling", "over_doorway", "canonical_balcony", "interior_partition", "garage_ramp"]) assert.ok(holdsYou(s), s);
  for (const s of ["furnishing:sofa", "furnishing:carpet", "room_trim", "canonical_window"]) assert.ok(!holdsYou(s), s);
  assert.ok(!holdsYou("interior", true));
});
