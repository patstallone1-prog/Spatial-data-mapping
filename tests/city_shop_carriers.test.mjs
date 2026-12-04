// A shop's baskets and carts (docs/city/shop-carriers.mjs, shop-floor.mjs): kept in stacks by the
// door and clear of it; carts in a supermarket only (core.mjs isSupermarket: the Marina's corner
// markets are no supermarkets); yours taken off its stack, a product taken into your hand, clicked
// into the basket or cart and out again, set down on the floor and picked up, the cart let go of.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";

import { groceryScale, isSupermarket, loadRules } from "../docs/city/core.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { planStore } from "../docs/city/store-room.mjs";
import { shopFloor } from "../docs/city/shop-floor.mjs";
import { CARRIERS, carrierStacks, stackStand } from "../docs/city/shop-carriers.mjs";
import { freeAt, occupancy, takeQuad, takeSegment } from "../docs/city/fitted-floor.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));

test("a grocery is a supermarket only if it is a chain's or big enough: the Marina's corner markets are corner stores", () => {
  assert.ok(isSupermarket({ name: "Safeway", area: 300 }));
  assert.ok(isSupermarket({ name: "2 Masonic Ave", area: 3200 }));
  assert.ok(isSupermarket({ area: 400 }, ["Trader Joe's"]));
  assert.ok(!isSupermarket({ name: "The Hollow Cow", area: 254 }));
  assert.ok(!isSupermarket({ name: "Marina Supermarket", area: 949 }), "named one, the size of a corner market");
  assert.deepEqual(groceryScale(["grocery", "deli"], { area: 140 }), ["convenience", "deli"]);
  assert.deepEqual(groceryScale(["grocery", "convenience"], { area: 140 }), ["convenience"]);
  const keep = ["grocery"];
  assert.equal(groceryScale(keep, { name: "Safeway" }), keep);
  // The server's own record of the district: Safeway the one supermarket.
  const C = JSON.parse(readFileSync(new URL("../server/city/canon/marina.json", import.meta.url)));
  const groc = C.places.filter((p) => p.keys.includes("shop:grocery")).map((p) => p.name);
  assert.deepEqual(groc, ["Safeway"]);
  assert.ok(C.places.find((p) => p.name === "The Hollow Cow").keys.includes("shop:convenience"));
});

test("the stacks stand along the front wall beside the door, clear of it and of the way in", () => {
  const O = occupancy(14, 16);
  takeSegment(O, -7, 0, -7, 16); takeSegment(O, 7, 0, 7, 16);
  // A counter across the front to the left, 2.4 m in.
  takeQuad(O, [-6.5, 2.1, -3, 2.1, -3, 2.7, -6.5, 2.7]);
  const free = (x, z) => freeAt(O, x, z);
  const sup = carrierStacks({ doorX: 1, width: 14, free, carts: true });
  assert.deepEqual(sup.map((s) => s.kind), ["cart", "basket"]);
  for (const s of sup) {
    assert.ok(Math.abs(s.x - 1) - s.half[0] >= CARRIERS.clear_m - 1e-9, `${s.kind} clear of the door`);
    assert.ok(s.z - s.half[1] < 0.6, `${s.kind} against the front wall`);
    const st = stackStand(s, 1);
    assert.ok(free(st.x, st.z), `${s.kind}: room to stand at it`);
    // Not in front of the counter.
    assert.ok(s.x - s.half[0] > -3 || s.x + s.half[0] < -6.5, `${s.kind} not before the counter (${s.x.toFixed(2)})`);
  }
  assert.ok(Math.abs(sup[0].x - sup[1].x) > sup[0].half[0] + sup[1].half[0], "not on top of each other");
  const corner = carrierStacks({ doorX: 0, width: 6, free: (x, z) => Math.abs(x) < 2.75 && z > 0.12 && z < 7.7, carts: false });
  assert.deepEqual(corner.map((s) => s.kind), ["basket"], "a corner store: baskets, no carts");
});

const T0 = Date.UTC(2026, 10, 9, 18, 0);
const MARINA = { lon: -122.4368, lat: 37.8003, county: "county:san-francisco" };
const place = { id: "g1", x: 0, z: 0, name: "Safeway", keys: ["use:retail", "shop:grocery"], area: 900, ...MARINA };
const F = { y: 0, I: { x: 0, z: 0, nx: 0, nz: 1 }, at: (u, v) => ({ x: v, z: u }), local: (x, z) => ({ u: z, v: x }) };
const skus = R.stores.kinds.grocery.items.filter((id) => !R.items[id].needs && (R.items[id].kg || 0) > 0 && R.items[id].kg < 1).slice(0, 2);

function setup() {
  const w = new CityWorld(R, { now: T0, seed: "carriers" });
  w.submit("ana", "join", { name: "Ana", at: { x: 0, z: 0, ...MARINA } });
  const plan = planStore({ width: 22, depth: 20, doorX: 0, name: "Safeway" }, "supermarket");
  const notes = [];
  const floor = shopFloor({ THREE, R, send: async (c, a) => w.submit("ana", c, a), notify: (t) => notes.push(t), getView: () => w, self: () => w.players.get("ana") });
  const parent = new THREE.Group(), g = new THREE.Group(); parent.add(g);
  floor.room(place, F, plan, g);
  const sh = plan.shelves.find((s) => s.section !== "checkout");
  const items = [];
  skus.forEach((sku, n) => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial(), 4);
    const list = Array.from({ length: 4 }, (_, k) => ({ x: sh.x + k * 0.12 + n * 0.6, y: sh.y, z: sh.z, yaw: 0 }));
    floor.stocked(sku, { set: (i, m) => mesh.setMatrixAt(i, m), count: (c) => { mesh.count = c; } }, list, 4, g);
    items.push(list[0]);
  });
  return { w, floor, plan, notes, items };
}

test("yours: off the stack by G, a product into your hand and clicked into the cart and out, set down and picked up, the cart let go of", async () => {
  const { w, floor, notes, items } = setup();
  const stacks = floor.stacks();
  const cartStack = stacks.find((s) => s.kind === "cart");
  assert.ok(cartStack && stacks.some((s) => s.kind === "basket"), "a supermarket: carts and baskets");
  // G beside the carts: one taken.
  const g = floor.grabHere({ x: cartStack.x, z: cartStack.z + 0.9 });
  assert.equal(g?.id, "cart");
  await g.run();
  assert.equal(w.players.get("ana").trolley.carrier, "cart");
  assert.equal(floor.state().you.carrier, "cart");
  // A product: in your hand, not yet in the cart.
  const at = { x: items[0].x, z: items[0].z - 0.8 };
  const it0 = floor.near(at, Math.PI);
  await floor.take(it0.item);
  assert.equal(floor.hand(), skus[0]);
  assert.equal(floor.youGot().length, 0);
  // Clicked into the cart; out again; back in.
  assert.ok(floor.toCarrier());
  assert.equal(floor.hand(), null);
  assert.deepEqual(floor.youGot(), [skus[0]]);
  assert.equal(floor.fromCarrier(), skus[0]);
  assert.equal(floor.hand(), skus[0]);
  // Another taken with one in hand: the one in hand goes into the cart.
  const it1 = floor.near({ x: items[1].x, z: items[1].z - 0.8 }, Math.PI);
  await floor.take(it1.item);
  assert.equal(floor.hand(), skus[1]);
  assert.deepEqual(floor.youGot(), [skus[0]]);
  // Set down on the floor: not yours now (back on the shop's books); picked up again.
  const before = w.onShelf(place, skus[1]);
  await floor.putDown(skus[1], { x: 2, y: 0, z: 3 });
  assert.equal(floor.hand(), null);
  assert.equal(w.players.get("ana").trolley.lines[skus[1]] || 0, 0);
  assert.equal(w.onShelf(place, skus[1]), before + 1);
  const [d] = floor.dropped();
  assert.equal(d.sku, skus[1]);
  await floor.takeDropped(d);
  assert.equal(floor.dropped().length, 0);
  assert.equal(floor.hand(), skus[1]);
  assert.equal(w.players.get("ana").trolley.lines[skus[1]], 1);
  // Let go of the cart: G again with nothing to take.
  const letgo = floor.grabHere({ x: 0, z: 5 });
  assert.equal(letgo.id, "letgo");
  letgo.run();
  assert.equal(floor.state().you.held, false);
  assert.ok(notes.some((n) => /click/i.test(n)));
});

test("in a corner store the shoppers' carts are baskets", () => {
  const w = new CityWorld(R, { now: T0, seed: "corner" });
  const corner = { ...place, id: "c1", name: "The Hollow Cow", keys: ["use:retail", "shop:convenience"], area: 120 };
  const plan = planStore({ width: 7, depth: 9, doorX: 0, name: "The Hollow Cow" }, "convenience");
  const floor = shopFloor({ THREE, R, send: async (c, a) => w.submit("ana", c, a), notify: () => {}, getView: () => w, self: () => null });
  const parent = new THREE.Group(), g = new THREE.Group(); parent.add(g);
  floor.room(corner, F, plan, g);
  assert.ok(!plan.grocery);
  assert.deepEqual(floor.stacks().map((s) => s.kind), ["basket"]);
  floor.walk({ id: "npc:x:0", indoors: corner.id, x: 0, z: 0.8, person: { work: "elsewhere" }, list: [{ item: skus[0], qty: 14 }], basket: "cart", visit: { f: 0, left_s: 300 } }, { x: 50, z: 50 }, 1 / 30, 12);
  assert.equal(floor.state().agents[0].carrier, "basket");
});
