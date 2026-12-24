// A street tree's lowest leaves are over the 80 inches of head room its walk must have (docs/170).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CROWN, liftCrown } from "../tools/unreal/tree_crowns.mjs";

test("the crown is lifted over the walk, the tree as tall as it was, nothing out of order", () => {
  const ys = [-0.1, 0, 0.1, 0.17, 0.4, 0.8, 1], up = liftCrown(ys, { low: 0.17, top: 1 }, 5);
  assert.ok(Math.abs(up[3] * 5 - CROWN.head_m) < 1e-9);
  assert.equal(up[0], -0.1);
  assert.equal(up[1], 0);
  assert.ok(Math.abs(up.at(-1) - 1) < 1e-9);
  assert.ok(up.every((y, i) => i === 0 || y > up[i - 1]));
});

test("a tall tree already clear, and a sapling, are left", () => {
  assert.equal(liftCrown([0, 1], { low: 0.3, top: 1 }, 9), null);
  assert.equal(liftCrown([0, 1], { low: 0.17, top: 1 }, 2.5), null);
});
