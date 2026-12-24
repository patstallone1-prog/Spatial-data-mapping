import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

const has = existsSync(new URL("../tools/unreal/node_modules/three", import.meta.url));

test("a tile's surface is cut into squares: every triangle once, in its own square", { skip: !has }, async () => {
  const THREE = await import("../tools/unreal/node_modules/three/build/three.module.js");
  const { cellsOf, CELL_M } = await import("../tools/unreal/cells.mjs");
  const g = new THREE.PlaneGeometry(250, 250, 40, 40).rotateX(-Math.PI / 2).translate(-1375, 3, -375);
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial()); mesh.name = "house_shell";
  const parts = cellsOf(mesh);
  assert.equal(parts.length, 4);
  assert.equal(parts.reduce((n, p) => n + p.geometry.index.count, 0), g.index.count);
  for (const p of parts) {
    assert.equal(p.material, mesh.material);
    p.geometry.computeBoundingBox();
    const size = p.geometry.boundingBox.getSize(new THREE.Vector3());
    assert.ok(size.x <= CELL_M + 13 && size.z <= CELL_M + 13, `${size.x} x ${size.z}`);
    assert.ok(p.geometry.getAttribute("position").count < g.getAttribute("position").count / 3, "only its own vertices");
  }
  assert.equal(new Set(parts.map((p) => p.name)).size, 4);
  assert.deepEqual(cellsOf(mesh, { least: 1e6 }), [mesh], "a small one is left whole");
});
