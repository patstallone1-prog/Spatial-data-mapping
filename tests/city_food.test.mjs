// Where bought food goes (docs/city/food.mjs): packaged things to the bag, a meal to the nearest
// table on its plate, a cone or a coffee to go into the hand; an item without the data is "pack".
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { createServing, nearestTable, placeOnTable, seatFor, serveOf, splitOrder, withoutServed } from "../docs/city/food.mjs";

const R = { items: {
  burger: { name: "Burger", kind: "prepared_food", serve: "table", vessel: "plate" },
  soup: { name: "Soup", kind: "prepared_food", serve: "table", vessel: "bowl" },
  cone: { name: "Ice cream cone", kind: "prepared_food", serve: "hand", vessel: null },
  chips: { name: "Chips", kind: "groceries", serve: "pack", vessel: null },
  soda: { name: "Soda", kind: "taxable" },
} };

test("each line goes where it is served; no data is pack", () => {
  assert.deepEqual(serveOf(R, "soda"), { serve: "pack", vessel: null });
  assert.deepEqual(serveOf(R, "soup"), { serve: "table", vessel: "bowl" });
  assert.deepEqual(serveOf(R, "nothing"), { serve: "pack", vessel: null });
  const s = splitOrder(R, [{ item: "burger", qty: 1 }, { item: "chips", qty: 2 }, { item: "cone", qty: 1 }, { item: "soda", qty: 1 }]);
  assert.deepEqual(s.table.map((l) => l.item), ["burger"]);
  assert.deepEqual(s.hand.map((l) => l.item), ["cone"]);
  assert.deepEqual(s.pack.map((l) => l.item), ["chips", "soda"]);
});

test("the nearest table with room; its places round its edge, the diner's side first", () => {
  const tables = [{ x: 0, z: 0, y: 0.75, w: 0.8, d: 0.8 }, { x: 3, z: 0, y: 0.75, w: 0.8, d: 0.8 }, { x: 40, z: 0, y: 0.75 }];
  assert.equal(nearestTable(tables, { x: 2.6, z: 0 }), 1);
  // Full (four meals on it): the next nearest.
  assert.equal(nearestTable(tables, { x: 2.6, z: 0 }, { busy: [0, 4] }), 0);
  // Too far: none.
  assert.equal(nearestTable(tables, { x: 100, z: 0 }), null);
  const spot = placeOnTable(tables[0], 0, { x: 0, z: -2 });
  assert.ok(spot.z < 0 && Math.abs(spot.x) < 1e-9, "the place facing the diner");
  assert.ok(Math.abs(spot.z) < 0.4 && spot.y === 0.75, "on the top, in from the edge");
  assert.deepEqual(seatFor([{ x: 0, z: -0.7 }, { x: 5, z: 5 }], spot), { x: 0, z: -0.7 });
  assert.equal(seatFor([{ x: 5, z: 5 }], spot), null);
});

test("served meals wait on their table, off the bar, and are cleared once eaten", () => {
  const added = [];
  const inv = { burger: 1, chips: 2 };
  const S = createServing({ THREE, R, add: (g) => added.push(g), makeDish: () => ({ group: new THREE.Group() }),
    tables: () => [{ key: "t1", x: 0, z: 0, y: 0.75, w: 0.8, d: 0.8 }], seats: () => [{ x: 0, z: -0.7, yaw: 0 }], inventory: () => inv });
  assert.equal(S.serve([{ item: "burger", qty: 1 }], { x: 0, z: -2 }), 1);
  assert.equal(added.length, 1);
  const m = S.list()[0];
  assert.equal(m.y, 0.75);
  assert.deepEqual(withoutServed(inv, S.list()), { chips: 2 });
  assert.deepEqual(S.without(inv), { chips: 2 });
  assert.deepEqual(S.seatOf(m), { x: 0, z: -0.7, yaw: 0 });
  // Being eaten (in the hand, drawn by the eating): hidden on the table; eaten: gone.
  m.eating = true; S.step("burger", { x: 0, z: -0.7 });
  assert.equal(m.group.visible, false);
  assert.equal(S.eating(), m);
  delete inv.burger; S.step(null, { x: 0, z: -0.7 });
  assert.equal(S.list().length, 0);
  assert.equal(m.group.parent, null);
  // No table near: nothing placed (the page hands it over instead).
  const none = createServing({ THREE, R, add: () => {}, makeDish: () => null, tables: () => [], seats: () => [] });
  assert.equal(none.serve([{ item: "soup", qty: 1 }], { x: 0, z: 0 }), 0);
});

test("the meal is marked as being eaten on arrival, not on the click across the room", async () => {
  // served.step lets go of a meal more than 3.5 m from you: marked at the click, a walk from
  // further off cleared it before you sat (page run 6, 2026-11-28: sat down with nothing in hand).
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("function sitToMeal(m)"), src.indexOf("function holdItem("));
  assert.ok(body.includes("goTo(seat.x, seat.z, 1.1, () => { m.eating = true; sitAt(seat);"));
  assert.ok(!/const seat = served\.seatOf\(m\);\s*m\.eating = true;/.test(body));
});

test("the table ahead of a diner: the room's own tables first; a ray cast has its camera", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("function tableAhead()"), src.indexOf("function climbKey()"));
  assert.ok(body.indexOf("for (const t of tablesHere())") < body.indexOf("intersectObject"));
  assert.ok(body.includes("tableRay.camera = ctx.camera?.() || null"));
  assert.ok(body.includes("try { hits = tableRay.intersectObject(r, true); } catch"));
});
