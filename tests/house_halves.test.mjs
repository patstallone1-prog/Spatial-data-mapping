// The halves of houses that a cut at a square's line took away (tools/unreal/house_halves.mjs, docs/202).
import assert from "node:assert/strict";
import { test } from "node:test";
import { outline, overLine, standing } from "../tools/unreal/house_halves.mjs";

// Three walls of 1 m: in the square, over its line in the house, over its line in another house; and a piece of walk over the line.
const wall = (x, z) => [x, 0, z, x + 1, 0, z, x, 3, z], tile = (...meshes) => { const accessors = [], data = [], nodes = [], list = []; for (const [surface, material, points] of meshes) { const n = points.length / 3; accessors.push({ type: "VEC3", componentType: 5126, count: n, bufferView: 0 }, { type: "SCALAR", componentType: 5125, count: n, bufferView: 0 }); data.push(new Float32Array(points), new Uint32Array(n).map((_, i) => i)); list.push({ primitives: [{ attributes: { POSITION: data.length - 2 }, indices: data.length - 1, material }] }); nodes.push({ mesh: list.length - 1, name: `${surface}@0_0`, extras: { surface } }); } return { doc: { nodes, meshes: list, accessors, bufferViews: [{}], materials: [{ name: "brick", pbrMetallicRoughness: { baseColorTexture: { index: 1 } } }, { name: "stone" }], textures: [{ source: 0 }, { source: 1 }], images: [{ name: "not used" }, { name: "bricks" }], scenes: [{ nodes: nodes.map((_, i) => i) }], scene: 0 }, data, view: () => Buffer.alloc(0) }; };
const square = { x0: 0, x1: 250, z0: 0, z1: 250 }, rings = new Map([["7", outline([[240, 10], [260, 10], [260, 20], [240, 20]])], ["8", outline([[262, 10], [270, 10], [270, 20], [262, 20]])]]);
test("only the named house's faces over the line, with their material and picture", () => {
  const r = overLine(tile(["building", 0, [...wall(244, 10), ...wall(254, 10), ...wall(265, 10)]], ["walk", 1, wall(254, 12)]), square, rings, new Set(["7"]));
  assert.deepEqual(r.got, { 7: 1 }); const { doc, data } = r.file; assert.equal(doc.nodes.length, 1); assert.equal(doc.nodes[0].name, "building@0_0"); assert.deepEqual([...data[0]], wall(254, 10)); assert.deepEqual(doc.accessors[0].min, [254, 0, 10]); assert.equal(doc.materials.length, 1); assert.equal(doc.images[doc.textures[doc.materials[0].pbrMetallicRoughness.baseColorTexture.index].source].name, "bricks");
});
test("a face that stands already is not added again, nor one outside our squares", () => {
  const file = tile(["building", 0, [...wall(254, 10), ...wall(257, 10)]]), held = standing(); held.put(tile(["building", 0, wall(254, 10.01)]), { x0: 250, x1: 500, z0: 0, z1: 250 });
  assert.deepEqual(overLine(file, square, rings, new Set(["7"]), held).got, { 7: 1 }); assert.equal(overLine(file, square, rings, new Set(["7"]), null, (x) => x < 250), null);
});
