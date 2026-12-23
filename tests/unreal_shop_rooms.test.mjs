// The city's shop rooms laid out for the export (tools/unreal/shop_rooms.mjs).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { loadRules } from "../docs/city/core.mjs";
import { frameBehind, shopRoom, tradeOf } from "../tools/unreal/shop_rooms.mjs";

// (three is the Unreal tools' own package: not there, the rooms themselves are not built.)
const kit = new URL("../tools/unreal/node_modules/three/build/three.module.js", import.meta.url), THREE = existsSync(kit) ? await import(kit) : null;
const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const doc = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) }) };
const ring = [[0, 0], [8, 0], [8, 15], [0, 15]], door = { cx: 2, cz: 0, nx: 0, nz: 1 };

test("a shop's trade is its tenants', and a restaurant has a kitchen", () => {
  assert.equal(tradeOf(R, { archetype: "retail", shops: [{ t: "books", n: "Books Inc" }] }).kitchen, null);
  assert.ok(tradeOf(R, { archetype: "restaurant", shops: [{ t: "cafe", n: "A Café" }] }).kitchen);
  assert.equal(tradeOf(R, { archetype: "residential" }).sells, false);
});

test("the room is behind the door, inside the building", () => {
  const F = frameBehind(ring, door);
  assert.ok(F.width > 3 && F.depth > 10, JSON.stringify(F));
  for (const [u, v] of [[0.05, -F.width / 2], [0.05, F.width / 2], [F.depth, -F.width / 2], [F.depth, F.width / 2]]) {
    const x = F.x + F.nx * u + F.nz * v, z = F.z + F.nz * u - F.nx * v;
    assert.ok(x > -0.01 && x < 8.01 && z > -0.01 && z < 15.01, `${x},${z}`);
  }
  // Seen from the frame's middle the door is where it is.
  assert.ok(Math.abs(F.x + F.nz * F.doorX - 2) < 1e-6);
  assert.equal(frameBehind([[0, 0], [1, 0], [1, 1], [0, 1]], { cx: 0.5, cz: 0, nx: 0, nz: 1 }), null);
});

for (const [what, way] of [["store", { osm_id: 5, archetype: "retail", shops: [{ t: "clothes", n: "Frocks" }] }], ["restaurant", { osm_id: 6, archetype: "restaurant", shops: [{ t: "restaurant", n: "Trattoria" }] }]])
  test(`a ${what}: a floor to stand on, its fixtures inside its walls, none glowing`, { skip: !THREE }, () => {
    const got = shopRoom(THREE, R, { way, ring, door, y: 4, doc }), box = new THREE.Box3();
    const floor = got.group.children.find((o) => o.name === "shop-floor");
    assert.ok(Math.abs(box.setFromObject(floor).min.y - 4) < 1e-6 && Math.abs(box.max.y - 4) < 1e-6);
    let pieces = 0;
    got.group.traverse((o) => {
      if (!o.isMesh || o.userData.surface !== "furnishing:shop") return;
      pieces += 1;
      assert.ok(o.material.isMeshStandardMaterial && o.material.emissive.getHex() === 0);
      box.setFromObject(o);
      assert.ok(box.min.x > -0.3 && box.max.x < 8.3 && box.min.z > -0.3 && box.max.z < 15.3, `${o.name} ${JSON.stringify(box)}`);
    });
    assert.ok(pieces > 0);
    assert.ok(got.lights.length >= 2 && got.lights.every(([x, , z]) => x > 0 && x < 8 && z > 0 && z < 15));
  });
