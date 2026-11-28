// Rooms people can use (docs/84-buildings.md): every chair faces its table, nothing to sit at is
// in a kitchen, a clear way from the door to the counter and to every table, and no more tables
// than the place has floor for -- for the city's own restaurant rooms and the drawn scene.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadRules } from "../docs/city/core.mjs";
import { planRestaurant, restaurantService, tableParts, kitchenOf, SERVICE_TIERS } from "../docs/city/restaurant-room.mjs";
import { chairsFacing, checkRoom, clearWays, facingError, faceTables, inKitchen, polygonArea } from "../docs/city/seating-check.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));

test("the check itself: a chair facing away from its table is caught, and turned it passes", () => {
  const table = { x: 0, z: 0, w: 0.8, d: 0.8 };
  const toward = { x: 0, z: 0.7, yaw: 0 };           // north of the table, looking -z: at it
  const away = { x: 0, z: 0.7, yaw: Math.PI };
  assert.ok(facingError(toward, [table]) < 1);
  assert.ok(facingError(away, [table]) > 170);
  assert.equal(chairsFacing([toward, away], [table]).backwards.length, 1);
  assert.equal(chairsFacing(faceTables([away], [table]), [table]).backwards.length, 0);
  // Any part of a table in the kitchen counts.
  assert.equal(inKitchen({ tables: [{ x: 0, z: 2.9, w: 1, d: 1 }], kitchens: [[[-5, 3], [5, 3], [5, 6], [-5, 6]]] }).length, 1);
  assert.equal(inKitchen({ tables: [{ x: 0, z: 2.4, w: 1, d: 1 }], kitchens: [[[-5, 3], [5, 3], [5, 6], [-5, 6]]] }).length, 0);
  // A table shut in behind a wall of others is not reached.
  const ring = [[-3, 0], [3, 0], [3, 6], [-3, 6]];
  const wall = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((x) => ({ x, z: 3, w: 1, d: 0.8 }));
  const ways = clearWays({ ring, door: { x: 0, z: 0 }, tables: [...wall, { x: 0, z: 5, w: 0.8, d: 0.8 }] });
  assert.ok(ways.unreached.includes(6));
});

const KINDS = ["american", "diner", "seafood", "italian", "cafe", "pizza", "japanese", "mexican"];
const SHAPES = [
  { width: 12, depth: 14 }, { width: 7, depth: 18 }, { width: 4.4, depth: 10 }, { width: 22, depth: 20 },
  { width: 12, depth: 14, doorX: 1, outline: [[-6, 0], [6, 0], [6, 7], [3, 7], [3, 14], [-6, 14], [-6, 0]] },
  { width: 16, depth: 12, doorX: -3, outline: [[-8, 0], [8, 0], [8, 12], [-2, 12], [-2, 6], [-8, 6], [-8, 0]] },
];

test("every planned dining room keeps the rules: chairs at their tables, none in the kitchen, ways through, density", () => {
  let rooms = 0, tables = 0;
  for (const kind of KINDS) for (const shape of SHAPES) {
    const plan = planRestaurant(shape, restaurantService(R, kind));
    const sat = plan.fixtures.filter((f) => ["table", "booth", "banquette", "ledge"].includes(f.role));
    const parts = sat.map(tableParts);
    const tops = parts.map((p) => ({ ...p.top, yaw: 0 })), chairs = parts.flatMap((p) => p.chairs), benches = parts.flatMap((p) => p.bench);
    const kitchens = kitchenOf(plan.ring, plan.counterZ);
    const counter = plan.fixtures.find((f) => f.role === "counter");
    const dining = polygonArea(plan.ring) - kitchens.reduce((a, k) => a + polygonArea(k), 0);
    const tier = SERVICE_TIERS[plan.service.style];
    const label = `${kind} ${JSON.stringify(shape)}`;
    // Every chair (and booth place, and stool) faces its own table.
    assert.equal(chairsFacing(sat.flatMap((f, i) => [...parts[i].chairs, ...parts[i].bench].map((c) => ({ ...c, table: i }))), tops).backwards.length, 0, label);
    assert.equal(chairsFacing([...chairs, ...benches], tops).backwards.length, 0, `${label}: a chair nearer another table than its own`);
    // The plan's seats are the drawn ones, each with its table.
    assert.equal(plan.seats.length, chairs.length + benches.length, label);
    for (const s of plan.seats) assert.ok(facingError(s, [tops[sat.indexOf(plan.fixtures[s.table])]]) <= 60, label);
    const own = sat.flatMap((f, i) => [...parts[i].chairs, ...parts[i].bench].map((c) => ({ ...c, table: i })));
    assert.equal(inKitchen({ tables: tops, chairs, kitchens }).length, 0, label);
    assert.ok(sat.length <= Math.max(1, Math.floor(dining / tier.table_m2)), `${label}: ${sat.length} tables on ${dining.toFixed(1)} m2`);
    assert.ok(plan.seats.length <= Math.max(4, Math.floor(dining / tier.seat_m2)), label);
    if (counter && sat.length) {
      const ways = clearWays({ ring: plan.ring, door: { x: plan.doorX, z: 0.05 }, cell: 0.15, tables: tops, chairs, fixtures: [],
        counter: { x: counter.x, z: counter.z, w: counter.w, d: counter.d } });
      assert.deepEqual(ways.unreached, [], label);
      assert.equal(ways.counter, true, label);
    }
    const all = checkRoom({ tables: tops, chairs, kitchens });
    assert.ok(all.ok, label);
    rooms += 1; tables += sat.length;
  }
  assert.ok(tables > rooms * 2, `${tables} tables over ${rooms} rooms: the rules must not empty the rooms`);
});

test("the drawn scene's seats are the plan's, and each faces its table", async () => {
  const THREE = await import("../docs/vendor/three-0.160.0/three.module.min.js");
  const { restaurantScene } = await import("../docs/city/restaurant-scene.mjs");
  const doc = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }) }), width: 0, height: 0 }) };
  for (const kind of ["american", "diner", "seafood"]) {
    const plan = planRestaurant({ width: 12, depth: 14 }, restaurantService(R, kind));
    const group = restaurantScene(THREE, plan, { doc, name: "Test", shellEnabled: false });
    const drawn = group.userData.seats.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw }));
    const tops = plan.fixtures.filter((f) => ["table", "booth", "banquette", "ledge"].includes(f.role)).map((f) => ({ ...tableParts(f).top, yaw: 0 }));
    const atTables = drawn.filter((s) => tops.some((t) => Math.abs(s.x - t.x) < 1.3 && Math.abs(s.z - t.z) < 1.3));
    assert.ok(atTables.length >= plan.seats.length, kind);
    assert.equal(chairsFacing(atTables, tops).backwards.length, 0, kind);
  }
});

test("every courthouse chair faces its desk or table (the courtroom's were backwards)", async () => {
  const { courtChairs, seatsOf, canWalk } = await import("../docs/city/courthouse.mjs");
  const chairs = courtChairs();
  let checked = 0;
  for (const c of chairs) {
    if (!c.table) continue;
    const [x0, z0, x1, z1] = c.table, table = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
    assert.ok(facingError(c, [table]) <= 60, `chair at ${c.x}, ${c.z} faces ${(facingError(c, [table]) | 0)} degrees off its table`);
    checked += 1;
  }
  assert.ok(checked >= 40, `${checked} chairs checked`);
  // Each sitter's seat is a chair, facing the same way.
  const S = seatsOf();
  for (const role of ["judge", "clerk", "reporter", "witness", "bailiff", "prosecution", "defence", "jurors", "deliberation"])
    for (const s of S[role]) assert.ok(chairs.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < 0.05 && Math.abs(Math.atan2(Math.sin(c.yaw - s.yaw), Math.cos(c.yaw - s.yaw))) < 0.01), `${role} at ${s.x}, ${s.z}`);
  assert.equal(typeof canWalk, "function");
});
