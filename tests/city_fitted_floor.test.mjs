// A shop's fitted interior made walkable for its other shoppers (docs/city/fitted-floor.mjs): what
// stands on its floor taken off a grid, the shelves found from where the stock is, each till's
// places; and the shoppers walked through it (shop-floor.mjs navigate) to their list, a till and
// out, never through a wall or a shelf.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";

import { loadRules } from "../docs/city/core.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { FITTED, canWalkFitted, fittedPlan, freeAt, occupancy, shelvesOf, takeQuad, takeSegment, takeTriangle, tillPlaces } from "../docs/city/fitted-floor.mjs";
import { shopFloor } from "../docs/city/shop-floor.mjs";
import { storeNav } from "../docs/city/npc-steer.mjs";

test("walls and what stands on the floor are taken, with a body's room round them", () => {
  const O = occupancy(10, 12);
  // A wall across at z = 6 with a doorway from x = 1 to 2.
  takeSegment(O, -5, 6, 1, 6); takeSegment(O, 2, 6, 5, 6);
  assert.ok(!freeAt(O, 0, 6) && !freeAt(O, 0, 6 + FITTED.body_m * 0.8), "the wall and a body's width off it");
  assert.ok(freeAt(O, 1.5, 6), "the doorway");
  assert.ok(freeAt(O, 0, 3) && freeAt(O, 0, 9));
  // A shelf 4 m long, 0.6 deep, at (−2, 3): its inside taken (a footprint, not a line).
  takeQuad(O, [-4, 2.7, 0, 2.7, 0, 3.3, -4, 3.3]);
  assert.ok(!freeAt(O, -2, 3) && !freeAt(O, -2, 2.6));
  assert.ok(freeAt(O, -2, 2.2), "the aisle beside it");
  // A triangle lying flat: its inside.
  const T = occupancy(4, 4);
  takeTriangle(T, -1.5, 0.5, 1.5, 0.5, 0, 3.5, 0.01);
  assert.ok(!freeAt(T, 0, 1.5) && freeAt(T, 1.6, 3.4));
  // Off the frame's sides.
  assert.ok(!freeAt(O, -4.9, 3) && !freeAt(O, 0, 0.05) && !freeAt(O, 0, 11.9));
});

test("a shelf faces its open side; a till's customer stands toward the door, its cashier behind", () => {
  const O = occupancy(10, 12);
  // A shelf against the right wall (x = 5): items in a row along z at x = 4.6; open toward -x.
  takeQuad(O, [4.3, 3, 5, 3, 5, 7, 4.3, 7]);
  const items = Array.from({ length: 12 }, (_, k) => ({ key: "s1", x: 4.6, z: 3.2 + k * 0.3 }));
  const [sh] = shelvesOf(items, (x, z) => freeAt(O, x, z));
  const k = sh.deep / 2 + 0.45, sx = sh.x - Math.sin(sh.yaw) * k, sz = sh.z - Math.cos(sh.yaw) * k;
  assert.ok(sx < sh.x && freeAt(O, sx, sz), `stands at (${sx.toFixed(2)}, ${sz.toFixed(2)})`);
  // A counter at z = 2 across the front: its customer on the door side (smaller z).
  takeQuad(O, [-2, 1.7, 0, 1.7, 0, 2.3, -2, 2.3]);
  const p = tillPlaces(-1, 2, (x, z) => freeAt(O, x, z), 0);
  assert.ok(p.shopper.z < 2 && freeAt(O, p.shopper.x, p.shopper.z));
  assert.ok(p.cashier.z > 2, "the cashier behind it");
  assert.equal(tillPlaces(0, 0, () => false), null, "a till walled in");
});

// A grocery's fitted interior: walls round a 14 x 16 m floor, a back room behind a wall at z = 13
// with its doorway, four gondolas, two tills by the door. The interior as drawn, in a frame like
// view.mjs shopFrame's (front on the x axis, in toward +z).
const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const T0 = Date.UTC(2026, 10, 9, 18, 0);
const MARINA = { lon: -122.4368, lat: 37.8003, county: "county:san-francisco" };
const place = { id: "fg1", x: 0, z: 0, name: "Chestnut Market", keys: ["use:retail", "shop:grocery"], area: 220, shops: ["grocery"], ...MARINA };
const F = { y: 0, W: 14, D: 16, I: { x: 0, z: 0, nx: 0, nz: 1 }, at: (u, v) => ({ x: v, z: u }), local: (x, z) => ({ u: z, v: x }) };
const gondolas = [-4.5, -1.5, 1.5, 4.5].map((x) => ({ x, z0: 5.2, z1: 11 }));
const tillsAt = [{ x: -4.5, z: 2.0 }, { x: -1.5, z: 2.0 }];
function interior() {
  const O = occupancy(F.W, F.D);
  takeSegment(O, -7, 16, 7, 16); takeSegment(O, -7, 0, -7, 16); takeSegment(O, 7, 0, 7, 16);
  takeSegment(O, -7, 13, 4, 13); takeSegment(O, 5.4, 13, 7, 13);
  for (const g of gondolas) takeQuad(O, [g.x - 0.45, g.z0, g.x + 0.45, g.z0, g.x + 0.45, g.z1, g.x - 0.45, g.z1]);
  for (const t of tillsAt) takeQuad(O, [t.x - 0.9, t.z - 0.35, t.x + 0.9, t.z - 0.35, t.x + 0.9, t.z + 0.35, t.x - 0.9, t.z + 0.35]);
  return O;
}
const pick = R.stores.kinds.grocery.items.filter((id) => !R.items[id].needs && (R.items[id].kg || 0) > 0 && R.items[id].kg < 1.5).slice(0, 5);

function setup() {
  const w = new CityWorld(R, { now: T0, seed: "fitted" });
  w.submit("ana", "join", { name: "Ana", at: { x: 0, z: 0, ...MARINA } });
  const floor = shopFloor({ THREE, R, send: async (c, a) => w.submit("ana", c, a), notify: () => {}, getView: () => w, self: () => w.players.get("ana") });
  floor.fitted(place);
  // The stock on both faces of each gondola (each face a stretch of shelf: its own object).
  const scene = new THREE.Group();
  pick.forEach((sku, n) => {
    const g = gondolas[n % gondolas.length], side = n % 2 ? 1 : -1, obj = new THREE.Group();
    scene.add(obj);
    const list = Array.from({ length: 8 }, (_, k) => ({ x: g.x + side * 0.35, y: 1.1, z: g.z0 + 0.4 + k * 0.7, yaw: 0 }));
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial(), 8);
    floor.stocked(sku, { set: (i, M) => m.setMatrixAt(i, M), count: (k) => { m.count = k; } }, list, 8, obj);
  });
  // The tills, as the fitted interior's hooks give them.
  for (const t of tillsAt) { const o = new THREE.Object3D(); o.position.set(t.x, 0.9, t.z); scene.add(o); floor.till(o, { role: "checkout" }); }
  const O = interior();
  const plan = fittedPlan({ width: F.W, depth: F.D, doorX: 2.5, grocery: true, occ: O });
  const holders = new THREE.Group(); new THREE.Group().add(holders);
  assert.ok(floor.navigate({ F, plan, parent: holders }));
  return { w, floor, plan, O };
}

test("in a fitted grocery the shoppers walk their list round its gondolas, pay at a till and go out", () => {
  const { floor, plan } = setup();
  assert.ok(floor.navigable());
  const st0 = floor.state();
  assert.ok(st0.fitted && st0.tills.length === 2);
  const grid = storeNav(plan, canWalkFitted, 0.3);
  const entries = [
    { id: "npc:f1:0", indoors: place.id, x: 2.5, z: 0.8, person: { work: "elsewhere" }, list: [{ item: pick[0], qty: 2 }, { item: pick[3], qty: 1 }], basket: "cart", visit: { f: 0, left_s: 240 } },
    { id: "npc:f2:0", indoors: place.id, x: 2.8, z: 0.8, person: { work: "elsewhere" }, list: [{ item: pick[1], qty: 1 }], basket: "basket", visit: { f: 0, left_s: 120 } },
    { id: "npc:f3:0", indoors: place.id, x: 3.1, z: 0.9, person: { work: "elsewhere" } },
  ];
  const out = new Set(), labels = new Set();
  let inside = 0, inWall = 0, cartIn = 0, carts = 0;
  for (let k = 0; k < 30 * 420 && out.size < 2; k += 1) {
    for (const e of entries) {
      if (out.has(e.id)) continue;
      const q = { ...e };
      floor.walk(q, { x: 50, z: 50 }, 1 / 30, 12);
      if (q.outOfShop) out.add(e.id);
    }
    floor.step({ x: 50, z: 50, yaw: 0 }, 1 / 30);
    for (const a of floor.state().agents) {
      if (a.out) continue;
      inside += 1;
      if (!grid.freeAt(a.x, a.z)) inWall += 1;
      if (a.cart) { carts += 1; if (!grid.freeAt(a.cart.x, a.cart.z)) cartIn += 1; }
      labels.add(a.label);
    }
  }
  const st = floor.state();
  assert.ok(st.shelves >= 4, `${st.shelves} shelves found from the stock`);
  assert.ok(out.has("npc:f1:0") && out.has("npc:f2:0"), `both with lists paid and went out: ${[...labels].join(", ")}`);
  assert.equal(st.byNpc, 4, "each thing on their lists taken off its shelf");
  assert.equal(inWall, 0, `never in a wall, a gondola or a till (${inWall} of ${inside})`);
  assert.ok(carts > 50 && cartIn < carts * 0.02, `the cart pushed and kept off the shelves (${cartIn} of ${carts})`);
  for (const l of ["taking a cart", "taking a basket", "heading out"]) assert.ok(labels.has(l), `${l}: ${[...labels].join(", ")}`);
  assert.ok([...labels].some((l) => /paying|scanning|waiting in line/.test(l)));
});

test("a fitted till is read where its lane stands once it is built and in the room", () => {
  const { floor } = setup();
  // The hook comes while the fixture is being made: an empty group, not yet in the room.
  const fixture = new THREE.Group();
  floor.till(fixture, { role: "checkout_lane" });
  assert.equal(floor.state().tills.length, 3);
  assert.equal(floor.state().tills[2].up, false, "not placed before it is in the room");
  // Then its counter (off its origin, as the lane's belt counter is) and its place in the room.
  const counter = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 3.2));
  counter.position.set(-0.35, 0.45, 0.6);
  fixture.add(counter);
  const holder = new THREE.Group(); holder.position.set(1.5, 0, 2.6); holder.add(fixture);
  new THREE.Group().add(holder);
  floor.step({ x: 50, z: 50, yaw: 0 }, 1 / 30);
  const t = floor.state().tills[2];
  assert.ok(t.up, "placed once it is in the room");
  assert.ok(Math.abs(t.at.x - 1.15) < 0.01 && Math.abs(t.at.z - 3.2) < 0.01, `at the counter's middle: ${JSON.stringify(t.at)}`);
  assert.ok(Math.hypot(t.shopper.x - 1.15, t.shopper.z - 3.2) < 2.7, `its customer by it: ${JSON.stringify(t.shopper)}`);
});

test("a shop room's shoppers are not given a fitted interior's walking", () => {
  const w = new CityWorld(R, { now: T0, seed: "fitted2" });
  const floor = shopFloor({ THREE, R, send: async (c, a) => w.submit("ana", c, a), notify: () => {}, getView: () => w, self: () => null });
  assert.equal(floor.navigable(), false);
  assert.equal(floor.navigate({ F, plan: fittedPlan({ width: 4, depth: 4, occ: occupancy(4, 4) }), parent: new THREE.Group() }), false, "not in a shop");
});
