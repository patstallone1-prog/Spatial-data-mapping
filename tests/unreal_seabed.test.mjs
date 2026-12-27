// The sea bed under Unreal's bay (tools/unreal/seabed.mjs).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";

const here = existsSync(new URL("../tools/unreal/node_modules/three", import.meta.url));

test("blue ground goes down, the shore and dry blue things stay", { skip: !here }, async () => {
  const THREE = await import("../tools/unreal/node_modules/three/build/three.module.js"), { seabed, BED_M } = await import("../tools/unreal/seabed.mjs");
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, -0.04, 0, 4, -0.04, 0, 0, 0.9, 4, 4, 5, 4], 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute([0.025, 0.12, 0.24, 0.025, 0.12, 0.24, 0.12, 0.12, 0.1, 0.025, 0.12, 0.24], 3));
  const out = seabed(g), y = [0, 1, 2, 3].map((i) => +out.getAttribute("position").getY(i).toFixed(2)), c = out.getAttribute("color");
  assert.deepEqual(y, [-0.04 - BED_M, -0.04 - BED_M, 0.9, 5]);
  assert.ok(c.getZ(0) < c.getX(0) && c.getZ(3) > c.getX(3));
  assert.equal(+g.getAttribute("position").getY(0).toFixed(2), -0.04, "the page's own ground is not touched");
  assert.equal(seabed(out), out, "laid once");
});
