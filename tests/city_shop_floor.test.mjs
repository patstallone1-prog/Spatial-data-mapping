// The shop floor as the page runs it (docs/city/shop-floor.mjs) against the world (shopping.mjs):
// a product drawn on a shelf is taken off it into your basket and is gone from the shelf; paid
// at a lane it is yours; and the other shoppers walk the aisles to a till and wait their turn.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";

import { loadRules } from "../docs/city/core.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { planStore } from "../docs/city/store-room.mjs";
import { shopFloor } from "../docs/city/shop-floor.mjs";
import { storeNav } from "../docs/city/npc-steer.mjs";
import { canWalkStore } from "../docs/city/store-room.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const T0 = Date.UTC(2026, 10, 9, 18, 0);
const MARINA = { lon: -122.4368, lat: 37.8003, county: "county:san-francisco" };
const place = { id: "g1", x: 0, z: 0, name: "Safeway", keys: ["use:retail", "shop:grocery"], area: 900, ...MARINA };
// A room frame like view.mjs shopFrame's, with its front on the x axis and in toward +z.
const F = { y: 0, I: { x: 0, z: 0, nx: 0, nz: 1 }, at: (u, v) => ({ x: v, z: u }), local: (x, z) => ({ u: z, v: x }) };
const sku = R.stores.kinds.grocery.items.find((id) => !R.items[id].needs && (R.items[id].kg || 0) > 0 && R.items[id].kg < 1);

function setup() {
  const w = new CityWorld(R, { now: T0, seed: "floor" });
  w.submit("ana", "join", { name: "Ana", at: { x: 0, z: 0, ...MARINA } });
  const plan = planStore({ width: 22, depth: 20, doorX: 0, name: "Safeway" }, "supermarket");
  const notes = [];
  const floor = shopFloor({ THREE, R, send: async (c, a) => w.submit("ana", c, a), notify: (t) => notes.push(t), getView: () => w, self: () => w.players.get("ana") });
  const parent = new THREE.Group(), g = new THREE.Group(); parent.add(g);
  floor.room(place, F, plan, g);
  // Six of the product faced on the first gondola shelf (an instanced stand-in).
  const sh = plan.shelves.find((s) => s.section !== "checkout");
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial(), 6);
  const stock = { set: (i, m) => mesh.setMatrixAt(i, m), count: (n) => { mesh.count = n; } };
  const list = Array.from({ length: 6 }, (_, k) => ({ x: sh.x + k * 0.12, y: sh.y, z: sh.z, yaw: 0 }));
  floor.stocked(sku, stock, list, 6, g);
  return { w, floor, plan, notes, sh, mesh, list };
}

test("taken off the shelf it is gone from it; paid for at a lane it is yours", async () => {
  const { w, floor, plan, notes, list } = setup();
  const here = { x: list[0].x, z: list[0].z - 0.8 };
  const near = floor.near(here, Math.PI);   // facing +z, toward the shelf
  assert.ok(near, "the product within reach");
  let acts = floor.actions(here, Math.PI, 12);
  assert.ok(acts.some((a) => a.id === "shelf" && a.key === "Click"));
  const r = await floor.take(near.item);
  assert.equal(r.ok, true, r.error);
  assert.equal(floor.state().gone, 1);
  assert.equal(w.onShelf(place, sku), 24 - 1);
  // At the first lane's shopper place: pay.
  const lane = plan.fixtures.find((f) => f.role === "checkout" && f.lane === 1);
  assert.ok(lane);
  const tills = floor.state().tills;
  assert.ok(tills.some((t) => t.kind === "staffed") && tills.some((t) => t.kind === "self"));
  const shopper = { x: lane.x - lane.side * (lane.w / 2 + 0.45), z: lane.z - 0.34 * lane.len };
  acts = floor.actions(shopper, 0, 12);
  const pay = acts.find((a) => a.id === "pay");
  assert.ok(pay, `a till: ${acts.map((a) => a.label).join(" | ")}`);
  const paid = await pay.run();
  assert.equal(paid.ok, true, paid?.error);
  assert.equal(w.players.get("ana").inventory[sku], 1);
  assert.ok(notes.some((n) => /yours, in your (hands|inventory)/.test(n)));
});

test("walking out with what is unpaid puts it back; the shelf drawn as the world has it", async () => {
  const { w, floor, list } = setup();
  const near = floor.near({ x: list[0].x, z: list[0].z - 0.8 }, Math.PI);
  await floor.take(near.item);
  await floor.close();
  assert.equal(w.onShelf(place, sku), 24);
  // Two bought by someone else: two drawn gone when the room is built again.
  w.submit("ben", "join", { name: "Ben", at: { x: 0, z: 0, ...MARINA } });
  w.submit("ben", "shop_carrier", { place, carrier: "basket" });
  w.submit("ben", "shelf_take", { place, item: sku, qty: 2 });
  const again = setup.call(null);
  void again;
  const plan = planStore({ width: 22, depth: 20, doorX: 0, name: "Safeway" }, "supermarket");
  const f2 = shopFloor({ THREE, R, send: async (c, a) => w.submit("ana", c, a), notify: () => {}, getView: () => w, self: () => w.players.get("ana") });
  const g = new THREE.Group(); new THREE.Group().add(g);
  f2.room(place, F, plan, g);
  const stock = { set: () => {}, count: () => {} };
  f2.stocked(sku, stock, list, 6, g);
  assert.equal(f2.state().gone, 2);
});

test("the other shoppers walk to the shelves and a till, in line, never through a shelf", () => {
  const { floor, plan } = setup();
  const entries = Array.from({ length: 6 }, (_, i) => ({ id: `npc:h${i}:0`, indoors: place.id, x: plan.doorX + (i - 3) * 0.4, z: 0.8, person: { work: "elsewhere" } }));
  const grid = new Map(), floorGrid = storeNav(plan, canWalkStore, 0.3);
  let lined = 0, moved = 0, inShelf = 0, steps = new Set();
  for (let k = 0; k < 30 * 90; k += 1) {
    for (const e of entries) floor.walk(e, { x: 0, z: -5 }, 1 / 30, 12);
    floor.step({ x: 50, z: 50, yaw: 0 }, 1 / 30);
    const st = floor.state();
    lined = Math.max(lined, ...st.tills.map((t) => t.line.length));
    for (const a of st.agents) { if (!floorGrid.freeAt(a.x, a.z)) inShelf += 1; steps.add(a.label); const key = a.id; if (grid.has(key) && Math.hypot(grid.get(key).x - a.x, grid.get(key).z - a.z) > 0.01) moved += 1; grid.set(key, { x: a.x, z: a.z }); }
  }
  assert.ok(moved > 100, "they walk");
  assert.ok(lined >= 1, "someone waited at a till");
  assert.equal(inShelf, 0, "nobody stood in a shelf");
  assert.ok(steps.has("looking along the shelves") && [...steps].some((l) => /paying|scanning|waiting in line/.test(l)), [...steps].join(", "));
});

test("a household's shopper: along the shelves for their list, into the cart, paid, out (pantry.mjs)", () => {
  const { floor, plan, mesh } = setup();
  // Three more things on three more shelves.
  const g = new THREE.Group(); new THREE.Group().add(g);
  const others = R.stores.kinds.grocery.items.filter((id) => id !== sku && !R.items[id].needs).slice(0, 3);
  const shelves = plan.shelves.filter((s) => s.section !== "checkout");
  others.forEach((id, n) => {
    const sh = shelves[(n + 3) % shelves.length];
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial(), 4);
    floor.stocked(id, { set: (i, M) => m.setMatrixAt(i, M), count: (k) => { m.count = k; } }, Array.from({ length: 4 }, (_, k) => ({ x: sh.x + k * 0.12, y: sh.y, z: sh.z, yaw: 0 })), 4, g);
  });
  void mesh;
  const list = [{ item: sku, qty: 2 }, ...others.map((item) => ({ item, qty: 1 }))];
  const entries = [
    { id: "npc:c1:0", indoors: place.id, x: plan.doorX, z: 0.8, person: { work: "elsewhere" }, list, basket: "cart", visit: { f: 0, left_s: 200 } },
    { id: "npc:c2:0", indoors: place.id, x: plan.doorX + 0.5, z: 0.8, person: { work: "elsewhere" }, list: [{ item: others[0], qty: 1 }], basket: "basket", visit: { f: 0, left_s: 90 } },
  ];
  const floorGrid = storeNav(plan, canWalkStore, 0.3);
  let inShelf = 0, cartInShelf = 0, out = new Set(), labels = new Set(), carts = 0;
  for (let k = 0; k < 30 * 400 && out.size < 2; k += 1) {
    for (const e of entries) {
      if (out.has(e.id)) continue;
      const q = { ...e };
      floor.walk(q, { x: 50, z: 50 }, 1 / 30, 12);
      if (q.outOfShop) out.add(e.id);
    }
    floor.step({ x: 50, z: 50, yaw: 0 }, 1 / 30);
    for (const a of floor.state().agents) {
      if (!a.out && !floorGrid.freeAt(a.x, a.z)) inShelf += 1;
      if (a.cart) { carts += 1; if (!floorGrid.freeAt(a.cart.x, a.cart.z)) cartInShelf += 1; }
      labels.add(a.label);
    }
  }
  const st = floor.state();
  assert.equal(out.size, 2, `both paid and gone out: ${[...labels].join(", ")}`);
  assert.equal(st.byNpc, 2 + others.length + 1, "each thing taken off the shelf");
  assert.equal(inShelf, 0, "nobody in a shelf");
  assert.ok(carts > 100, "the cart pushed");
  assert.ok(cartInShelf < carts * 0.02, `the cart kept off the shelves (${cartInShelf} of ${carts})`);
  for (const l of ["taking a cart", "taking a basket", "putting the basket back", "heading out"]) assert.ok(labels.has(l), `${l}: ${[...labels].join(", ")}`);
  assert.ok([...labels].some((l) => /^taking /.test(l) && !/cart|basket/.test(l)));
  assert.ok([...labels].some((l) => /paying|scanning/.test(l)));
});

test("walking up to any counter the till question is always there: buy (and leave), or with nothing to pay for, leave or keep shopping", async () => {
  const { w, floor, plan, list } = setup();
  const lanes = plan.fixtures.filter((f) => f.role === "checkout");
  const at = (lane) => ({ x: lane.x - lane.side * (lane.w / 2 + 0.45), z: lane.z - 0.34 * lane.len });
  // Nothing taken: still asked, with the way out.
  let left = 0;
  const empty = floor.offer(at(lanes[0]), 12, { leave: () => { left += 1; } });
  assert.ok(empty && /Nothing to pay for/.test(empty.text), JSON.stringify(empty));
  assert.equal(empty.yes, "Leave the shop");
  empty.run();
  assert.equal(left, 1);
  // Something taken: Buy, Buy and leave, Not yet -- at a lane closed at this hour as well (its
  // shopper is served by the open lane's cashier).
  const near = floor.near({ x: list[0].x, z: list[0].z - 0.8 }, Math.PI);
  await floor.take(near.item);
  const closed = lanes.find((l) => l.lane > 1) || lanes[0];
  const q = floor.offer(at(closed), 22, { leave: () => { left += 1; } });
  assert.ok(q && /^Buy /.test(q.text) && q.yes === "Buy" && q.no === "Not yet", JSON.stringify(q));
  assert.deepEqual(q.extra.map((x) => x.label), ["Buy and leave"]);
  await q.extra[0].run();
  assert.equal(w.players.get("ana").inventory[sku], 1, "paid: it is yours");
  assert.equal(left, 2, "and out of the shop");
});
