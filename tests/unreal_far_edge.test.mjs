import test from "node:test";
import assert from "node:assert/strict";
import { edgeIndex, isOf } from "../tools/unreal/far_edge.mjs";

const ring = [[0, 0], [8, 0], [8, 20], [0, 20]], v = (x, z, y = 0) => [x, y, z, 1, 1, 1, 0, 0];
test("a house's own walls and roof go, its neighbour's stay", () => {
  assert.ok(isOf([v(0, 0), v(8, 0), v(8, 0, 9)], ring));                       // its front
  assert.ok(isOf([v(-0.8, -0.8, 9), v(8.8, -0.8, 9), v(8.8, 20.8, 9)], ring));             // its roof, over the edge
  assert.ok(!isOf([v(8, 0), v(16, 0), v(16, 0, 9)], ring));                    // the next house's front
  assert.ok(!isOf([v(8, 0, 9), v(16, 0, 9), v(8, 20, 9)], ring));              // and roof
});
test("a triangle finds its house over the grid's lines", () => {
  const find = edgeIndex([{ id: "a", ring: ring.map(([x, z]) => [x + 46, z + 40]) }]);
  assert.equal(find([v(46, 40), v(54, 40), v(54, 60, 9)])?.id, "a"); assert.equal(find([v(300, 300), v(301, 300), v(300, 301)]), undefined);
});
