// The city's shop rooms laid out for the export (tools/unreal/shop_rooms.mjs).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { loadRules } from "../docs/city/core.mjs";
import { frameBehind, shopRoom, tenantAtDoor, tradeOf } from "../tools/unreal/shop_rooms.mjs";

// (three is the Unreal tools' own package: not there, the rooms themselves are not built.)
const kit = new URL("../tools/unreal/node_modules/three/build/three.module.js", import.meta.url), THREE = existsSync(kit) ? await import(kit) : null;
const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const doc = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) }) };
const ring = [[0, 0], [8, 0], [8, 15], [0, 15]], door = { cx: 2, cz: 0, nx: 0, nz: 1 };

test("a shop's trade is its tenants', and a restaurant has a kitchen", () => {
  assert.equal(tradeOf(R, { archetype: "retail", shops: [{ t: "books", n: "Books Inc" }] }).kitchen, null);
  assert.ok(tradeOf(R, { archetype: "restaurant", shops: [{ t: "cafe", n: "A Café" }] }).kitchen);
  assert.equal(tradeOf(R, { archetype: "residential" }).sells, false);
  // An hotel and an office are seen into and not gone into (docs/178); a shop under an office is a shop.
  for (const way of [{ archetype: "office" }, { archetype: "hotel" }, { archetype: "hotel", shops: [{ t: "hotel", n: "Chelsea Motor Inn" }] }, { archetype: "retail", shops: [{ t: "law_office", n: "Gonzberg Agency" }] }]) assert.equal(tradeOf(R, way).shell, true, JSON.stringify(way));
  for (const way of [{ archetype: "residential" }, { archetype: "office", shops: [{ t: "clothes", n: "Superga" }] }, { archetype: "restaurant", shops: [{ t: "cafe", n: "A Café" }] }]) assert.equal(tradeOf(R, way).shell, false, JSON.stringify(way));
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
test("a tenant's kind is its whole category's, and a building whose tenants do not cook has no kitchen (docs/175)", () => {
  const kinds = (t, n) => tradeOf(R, { archetype: "generic", shops: [{ t, n }] }).shops;
  for (const [t, n, k] of [["bar", "The Barbershop", "barber"], ["bar", "The Bar Method", "gym"], ["bar", "Sweetgreen", "restaurant"], ["bar", "For The Record", "bar"], ["hardware", "Furniture Envy Sofas", "home"],
    ["shop", "Joybird", "home"], ["hardware", "Frisco Vapor", "smoke_shop"], ["hardware", "MIT Computers", "electronics"], ["shop", "Verizon", "phone_store"], ["bank", "The UPS Store", "print_ship"], ["shop", "FedEx Office", "print_ship"], ["bank", "US Post Office", "print_ship"]]) assert.deepEqual(kinds(t, n), [k], n);
  for (const n of ["San Francisco Fire Station 16", "City College of San Francisco - Fort Mason Center", "Marina Court Apartments", "Young Performers Theatre"]) assert.equal(tradeOf(R, { archetype: "generic", shops: [{ t: "shop", n }] }).sells, false, n);
  assert.equal(tradeOf(R, { archetype: "restaurant", shops: [{ t: "salon", n: "Cut 'N Curl" }] }).kitchen, null);
});
test("a store in the export is furnished with models, all of it inside its walls, their own colours kept (docs/175)", { skip: !THREE }, async () => {
  const { storeKit } = await import("../docs/city/store-kit.mjs"), raster = await import("../tools/dev/raster.mjs"), kit = storeKit(raster.THREE, { loadModel: raster.modelLoader() }), box = new raster.THREE.Box3();
  await kit.all();
  for (const t of ["clothes", "pharmacy", "books", "hardware", "convenience", "furniture"]) {
    const got = shopRoom(raster.THREE, R, { way: { osm_id: 9, archetype: "retail", shops: [{ t: t === "furniture" ? "home" : t, n: "Frocks" }] }, ring, door, y: 4, doc, kit }), lot = got.group.children.find((o) => o.name === "store-kit");
    assert.deepEqual(lot.userData.missing, [], t);
    let n = 0, coloured = 0;
    lot.traverse((o) => { if (!o.isMesh) return; n += o.count; coloured += o.material.map || o.material.vertexColors ? 1 : 0; box.setFromObject(o); assert.ok(box.min.x > -0.02 && box.max.x < 8.02 && box.min.z > -0.02 && box.max.z < 15.02 && box.min.y > 3.98 && box.max.y < 7.2, `${t} ${o.name} ${JSON.stringify(box)}`); });
    assert.ok(n > 10 && coloured > 3, `${t}: ${n}`);
  }
});

test("a building shared by several: its one room has the name of the shop whose door it is behind", () => {
  // 2027 Chestnut Street, as it is recorded: three tenants, a door each, one room.
  const way = { osm_id: 272610346, archetype: "restaurant", shops: [{ t: "restaurant", n: "Pacific Catch" }, { t: "restaurant", n: "United Dumplings" }, { t: "laundry", n: "Arlene's Cleaners" }] };
  const front = JSON.parse(readFileSync(new URL("../docs/storefront-exteriors.json", import.meta.url))).buildings[way.osm_id], round = [[-1494.31, -324.72], [-1478.13, -327.28], [-1475.57, -310.69], [-1491.76, -308.13]];
  const at = (u) => ({ cx: -1494.31 + 16.18 * u / 16.38, cz: -324.72 - 2.56 * u / 16.38 });
  assert.equal(tenantAtDoor(front, round, at(3.1)), "Pacific Catch"); assert.equal(tenantAtDoor(front, round, at(8.6)), "United Dumplings"); assert.equal(tenantAtDoor(front, round, { cx: -1480, cz: -300 }), null); assert.equal(tenantAtDoor(null, round, at(8.6)), null);
  assert.equal(tradeOf(R, way, 275, "United Dumplings").name, "United Dumplings");
  assert.notEqual(tradeOf(R, way, 275, "Arlene's Cleaners").name, "Arlene's Cleaners", "a dining room is not the cleaner's");
  assert.equal(tradeOf(R, { archetype: "retail", shops: [{ t: "books", n: "Books Inc" }] }).name, "Books Inc");
});
