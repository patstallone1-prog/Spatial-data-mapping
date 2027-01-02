// The new homes on their way into Unreal (tools/interiors/home_rooms.mjs, docs/230-homes.md).
import assert from "node:assert/strict";
import test from "node:test";

import { colored, drawnTo, furtherIn, lookName, meshName, placeOf, tourOf } from "../tools/interiors/home_rooms.mjs";

test("a model with colors on one part has them on all: Unreal paints the others red", () => {
  const parts = colored([{ pos: [0, 0, 0, 1, 0, 0], col: [0.5, 0.5, 0.5, 1, 1, 1] }, { pos: [0, 0, 0] }]);
  assert.deepEqual([...parts[1].col], [1, 1, 1]);
  assert.equal(colored([{ pos: [0, 0, 0] }])[0].col, undefined);
});
test("the same paint is one material in every home", () => {
  const paint = { colour: [0.50001, 0.4, 0.3], rough: 0.8, metal: 0, picture: null };
  assert.equal(lookName(paint), lookName({ ...paint, colour: [0.5, 0.4, 0.3], alpha: 1 }));
  assert.notEqual(lookName(paint), lookName({ ...paint, picture: "homefloor_oakPale" }));
});
test("a picture is taken from inside the room, not from the door's casing", () => {
  const room = (x, y) => x > 0 && x < 4 && y > 0 && y < 3;
  assert.ok(Math.abs(furtherIn([0.1, 1.5], [4, 1.5], room)[0] - 0.9) < 1e-9);
  assert.ok(furtherIn([3.4, 1.5], [6, 1.5], room)[0] < 3.76);
});
test("pieces stand where the plan has them, y to the south, words the right way round", () => {
  const o = { role: "sofa", position_m: [1, 0.5, 2], rotation_deg: 90 };
  assert.deepEqual(placeOf(o), [100, -200, 50, -90, 1]);
  assert.deepEqual(placeOf({ ...o, role: "wall_art" }), [100, -200, 50, 90, 0]);
});
test("a piece is drawn as long as it is seen, within what rooms are", () => {
  assert.equal(drawnTo([0.02, 0.02, 0.02]), 2500);
  assert.equal(drawnTo([2, 1, 1]), 13000);
  assert.match(meshName("objaverse:0A-b"), /^SM_piece_objaverse_0a_b$/);
});
test("the walk without the new home is the walk with it", () => {
  const t = { id: "1", street: [1, 2, 3], looks: [["f0-living-R1", 1, 2, 3, 4], ["f0-closet-R2", 1, 2, 3, 4]], climbs: [] };
  const plain = (q) => q.split("\n").filter((l) => !l.startsWith("!Kerbside.Homes "));
  assert.deepEqual(plain(tourOf({ ...t, homes: 0 })), plain(tourOf(t)));
  assert.match(tourOf(t), /^1-f0-living-R1,/m);
  assert.doesNotMatch(tourOf({ ...t, some: ["living"] }), /closet/);
});
