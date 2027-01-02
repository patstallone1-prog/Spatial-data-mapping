// The new homes on their way into Unreal (tools/interiors/home_rooms.mjs, docs/230-homes.md).
import assert from "node:assert/strict";
import test from "node:test";

import { bestView, colored, drawnTo, editorTourOf, furtherIn, lampsOf, lookName, memoryTourOf, meshName, mirrored, placeOf, seenThrough, shadesOf, tourOf } from "../tools/interiors/home_rooms.mjs";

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
  assert.deepEqual(placeOf(o), [100, -200, 50, 90, 0]);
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
test("a room has one light where its lamps hang, and the same evenings every time", () => {
  const room = (id, kind) => ({ id, kind, polygon: { coordinates: [[[0, 0], [4, 0], [4, 3], [0, 3], [0, 0]]] } }), lamp = (x, r) => ({ role: "ceiling_lamp", room_id: r, position_m: [x, 2.4, 1.5] });
  const house = { storeys: [{ rooms: [room("a", "kitchen"), room("b", "closet")], objects: [lamp(1, "a"), lamp(3, "a"), { role: "sofa", room_id: "b", position_m: [0, 0, 0] }] }] };
  const [one, ...more] = lampsOf(house);
  assert.equal(more.length, 0);
  assert.deepEqual(one.slice(0, 4), [200, -150, 234, 340]);
  assert.deepEqual(lampsOf(house)[0], one);
});
test("the editor is looked at in a home nobody gave you: in, from above, a room, one thing more, and in again", () => {
  const t = editorTourOf({ id: "1", looks: [["1-f0-hallway-hall", 9, 9, 9, 9], ["1-f1-living-R1", 1, 2, 3, 4]] }).split("\n");
  assert.equal(t.filter((l) => l === "!Kerbside.StandIn 1 2 3 4").length, 2);
  assert.ok(t.indexOf("!Kerbside.EditHome") < t.indexOf("!Kerbside.HomeEditor add 0") && t.at(-3).startsWith("1-editor-after"));
});

test("a picture's spot is free, sees the room, and has nothing tall close ahead", () => {
  const ring = [[0, 0], [5, 0], [5, 4], [0, 4], [0, 0]], sofa = [2.5, 0.5, 2, 0.9, 0, 0.8], shelf = [4.8, 2, 0.35, 2, 0, 2];
  const v = bestView(ring, [sofa, shelf]);
  assert.ok(v.at[0] > 0.3 && v.at[1] > 0.3);
  const u = [v.to[0] - v.at[0], v.to[1] - v.at[1]], ahead = [v.at[0] + u[0] * 1.45, v.at[1] + u[1] * 1.45];
  assert.ok(ahead[0] < 4.63 && ahead[0] > 0 && ahead[1] > 0 && ahead[1] < 4);
  assert.equal(bestView([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], []), null);
});

test("what a home costs is asked at one place, before, with it, inside, and after", () => {
  const t = memoryTourOf({ id: "1", street: [1, 2, 3], looks: [["1-f1-living-R1", 1, 2, 3, 4]] }).split("\n");
  assert.equal(t.filter((l) => l === "!memreport -full").length, 5);
  assert.ok(t.indexOf("!Kerbside.Homes 0") < t.indexOf("!memreport -full") && t.indexOf("!Kerbside.Homes 1") > t.indexOf("!stat dumphitches"));
  assert.equal(new Set(t.filter((l) => /-memory-(none|comes|there|gone)/.test(l)).map((l) => l.split(",").slice(1, 4).join())).size, 1);
});

test("the light sees walls with their windows, and floors with the stairs' holes", () => {
  const ring = [[0, 0], [6, 0], [6, 4], [0, 4], [0, 0]], storey = (level) => ({ level, elevation_m: level * 3, height_m: 3, ceiling_m: 2.7, inside: { coordinates: [ring] }, walls: [{ segment: { coordinates: [[3, 0], [3, 3]] } }] });
  const house = { envelope: { footprint: { coordinates: [ring] }, windows: [{ edge: 0, a: [0, 0], b: [6, 0], u: 1, v: 1, w: 2, h: 1 }] }, storeys: [storey(0), storey(1)], stairs: [{ from_level: 0, to_level: 1, slab_opening: { coordinates: [[[1, 1], [2, 1], [2, 3], [1, 3], [1, 1]]] } }] }, all = shadesOf(house);
  const inBox = (x, y, z) => all.filter((b) => { const a = (-b[6] * Math.PI) / 180, dx = x * 100 - b[0], dy = -y * 100 - b[1], u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); return Math.abs(u) < b[3] / 2 && Math.abs(v) < b[4] / 2 && Math.abs(z * 100 - b[2]) < b[5] / 2; }).length;
  assert.equal(inBox(2, 0.15, 1.5), 0); // the window
  assert.ok(inBox(2, 0.15, 0.5) && inBox(2, 0.15, 2.5) && inBox(5, 0.15, 1.5) && inBox(3, 3.85, 1) && inBox(3, 1, 1));
  assert.equal(inBox(1.5, 2, 2.8), 0); // the stair's hole in the ceiling, and in the floor over it
  assert.equal(inBox(1.5, 2, 2.95), 0);
  assert.ok(inBox(4, 2, 2.8) && inBox(1.5, 2, 5.8) && inBox(1.5, 2, -0.05));
});

test("the plan's mirror is in the model, and its faces still look outwards", () => {
  const part = (v) => ({ getArray: () => v, setArray: (q) => (v = q), getCount: () => v.length / 3 }), all = { POSITION: part(new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0])), NORMAL: part(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1])) }, idx = part(new Uint16Array([0, 1, 2]));
  mirrored({ getRoot: () => ({ listMeshes: () => [{ listPrimitives: () => [{ getAttribute: (k) => all[k], getIndices: () => idx }] }] }) });
  const P = all.POSITION.getArray(), I = idx.getArray(), at = (k) => P.slice(I[k] * 3, I[k] * 3 + 3), [p, q, r] = [at(0), at(1), at(2)];
  assert.ok((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0); // still turned to +z, as its normal says
  assert.equal(Math.min(...P), -2);
});

test("only clear glass stays see-through", () => {
  assert.equal(seenThrough(0.18), "glass"); // the shower
  assert.equal(seenThrough(1, 0), "solid"); // a milky lamp
  assert.equal(seenThrough(1, 0.63), "cut"); // leaves
  assert.equal(seenThrough(0.16, 0), "solid"); // water
  assert.equal(seenThrough(0), "gone");
});
