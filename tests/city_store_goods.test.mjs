// What stands on a shop's shelves, its counter and its floor bay (docs/city/shelf-stock.mjs,
// store-room.mjs), and buying it (shop-floor.mjs buyQuestion, shopping.mjs shelf_faced): nothing
// floats, overhangs or stands in another thing; what is shown is what the shop sells; the count
// on the shelves is the count there is; the question at the till.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { aisleMap } from "../docs/city/aisles.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { bindingOf } from "../docs/city/objects.mjs";
import { auditStock, facedCounts, fits, fitsTurned, itemSize, sectionsFor, stacks, stockShelves, stockTriangles, wholeStacks } from "../docs/city/shelf-stock.mjs";
import { ASK_M, buyQuestion } from "../docs/city/shop-floor.mjs";
import { BUILT_IN, STORE_STOCK, planStore, storeProgramOf } from "../docs/city/store-room.mjs";
import { CityWorld } from "../docs/city/world.mjs";

const read = (p) => JSON.parse(readFileSync(new URL(`../docs/city/${p}`, import.meta.url)));
const R = loadRules(read("rules.json")), O = read("objects.json"), A = aisleMap(R);
const sizeOf = (id) => itemSize(O, R, id), goods = (kind) => (R.stores.kinds[kind]?.items || []).filter((id) => R.items[id] && !R.items[id].service && !R.items[id].parcel);
const stock = (plan, kind, seed = 5) => stockShelves(plan, sectionsFor(plan, goods(kind), A.aisleOf, (id) => Boolean(sizeOf(id)), { objects: O, sizeOf, seed }), sizeOf, (id) => A.displayOf[id], { trisOf: (id) => stockTriangles(O, id), seed });

test("every trade's room, three sizes, two doors: nothing over a board's edge, in the board above, in another thing or on air", () => {
  let rooms = 0, things = 0;
  for (const kind of Object.keys(R.stores.kinds)) for (const [width, depth] of [[5, 7], [7, 12], [10, 16]]) for (const doorX of [0, 1.2]) {
    const plan = planStore({ width, depth, doorX }, kind);
    if (!plan.shelves?.length) continue;
    const placed = stock(plan, kind), bad = auditStock(plan, placed, sizeOf);
    assert.deepEqual(bad.slice(0, 3).map((b) => `${b.id}: ${b.why}`), [], `${kind} ${width}x${depth} door ${doorX}`);
    // Only what the shop sells is on its shelves, each a real model.
    for (const id of placed.keys()) assert.ok(goods(kind).includes(id) && bindingOf(O, id), `${kind}: ${id}`);
    rooms += 1; things += [...placed.values()].reduce((n, l) => n + l.length, 0);
  }
  assert.ok(rooms > 100 && things > 20000, `${rooms} rooms, ${things} things`);
});

test("a room of ordinary size shows the whole of what a trade sells that has a model (timber apart)", () => {
  for (const kind of ["pharmacy", "hardware", "general", "home", "books", "toys", "pet", "electronics", "fuel"]) {
    const plan = planStore({ width: 7, depth: 12, doorX: 0.8 }, kind), placed = stock(plan, kind);
    const want = goods(kind).filter((id) => bindingOf(O, id) && Number.isFinite(stockTriangles(O, id)) && id !== "lumber");
    assert.deepEqual(want.filter((id) => !placed.has(id)), [], kind);
    assert.ok([...placed].reduce((n, [id, l]) => n + l.length * stockTriangles(O, id), 0) <= STORE_STOCK.budget + 2000, `${kind}: within the triangle budget`);
  }
  // The tall tools stand on the floor bay, the small things by the till.
  const hw = planStore({ width: 7, depth: 12, doorX: 0.8 }, "hardware"), placed = stock(hw, "hardware");
  const on = (id) => hw.shelves[placed.get(id)[0].s].section;
  assert.equal(on("ladder"), "bulk"); assert.equal(on("shovel"), "bulk");
  assert.ok(hw.shelves.some((s) => s.section === "counter") && [...placed.values()].flat().some((q) => hw.shelves[q.s].section === "counter"), "goods on the counter");
});

test("stacks stay whole when thinned; flat things and cans stack; a thing deeper than the board is turned or left off", () => {
  const spots = [];
  for (let i = 0; i < 10; i += 1) for (let L = 0; L < 3; L += 1) spots.push({ x: i * 0.1, y: L * 0.05, z: 0 });
  const kept = wholeStacks(spots, 12);
  assert.equal(kept.length, 12);
  for (const p of kept) if (p.y > 0) assert.ok(kept.some((q) => q.x === p.x && Math.abs(q.y - (p.y - 0.05)) < 1e-9), "something under it");
  assert.ok(stacks([0.3, 0.06, 0.2], "row") && stacks([0.07, 0.11, 0.07], "stack") && !stacks([0.06, 0.22, 0.06], "row") && !stacks([0.1, 0.02, 0.12], "peg"));
  const board = { len: 1, deep: 0.4, h: 0.3 };
  assert.ok(fits(board, [0.2, 0.3, 0.4]) && !fits(board, [0.2, 0.33, 0.2]) && !fits(board, [0.2, 0.2, 0.5]));
  assert.equal(fitsTurned(board, [0.04, 0.16, 0.6]), 1); assert.equal(fitsTurned(board, [0.2, 0.2, 0.2]), 0); assert.equal(fitsTurned(board, [0.6, 0.5, 0.6]), -1);
});

test("the room: no back room, a counter with a slot for goods, a floor bay, built-in shelving for the trades that have it", () => {
  for (const kind of ["pharmacy", "hardware", "books", "clothing", "general"]) {
    const p = planStore({ width: 8, depth: 14, doorX: 0 }, kind);
    assert.ok(!p.fixtures.some((f) => f.role === "partition") && p.floorEnd === 14, `${kind}: the whole depth is shop floor`);
    assert.equal(p.builtIn, BUILT_IN.has(storeProgramOf(kind)));
  }
  assert.ok(planStore({ width: 8, depth: 14, doorX: 0 }, "hardware").fixtures.some((f) => f.role === "bulk"));
  // A trade with nothing of its own to shelve has no shelving to stand bare.
  for (const kind of ["optician", "jewelry", "gallery"]) assert.ok(!planStore({ width: 7, depth: 10, doorX: 0 }, kind).fixtures.some((f) => ["gondola", "shelf", "stocked", "bookshelf", "display_table"].includes(f.role)), kind);
});

test("the question at the till: one thing by name, several by count, asked again when what you carry changes", () => {
  const o = { name: (id) => R.items[id].name, price: (id) => R.items[id].price, fmt: R.fmt };
  const one = buyQuestion({ bandage: 1 }, o), two = buyQuestion({ bandage: 1, vitamins: 2 }, o);
  assert.match(one.text, /^Buy the .* for .* \+ tax\?$/); assert.equal(one.n, 1);
  assert.match(two.text, /these 3 things/); assert.notEqual(one.key, two.key);
  assert.match(buyQuestion({ bandage: 2 }, { ...o, self: true }).text, /^Scan and buy 2 × /);
  assert.equal(buyQuestion({}, o), null);
  assert.ok(ASK_M > 1.4 && ASK_M < 3.5);
});

test("a resident's shop has out what its shelves face: the last one seen is the last one there", () => {
  const w = new CityWorld(R, { now: Date.UTC(2026, 0, 5, 18) });
  const shop = { id: "s1", x: 0, z: 0, keys: ["shop:pharmacy"] };
  w.submit("ana", "join", { name: "Ana" });
  Object.assign(w.player("ana"), { x: 0, z: 0 });
  const faced = facedCounts(new Map([["bandage", [{}, {}]], ["vitamins", [{}, {}, {}]], ["no_such", [{}]]]));
  const r = w.submit("ana", "shelf_faced", { place: shop, faced });
  assert.equal(r.ok, true); assert.deepEqual(r.faced, { bandage: 2, vitamins: 3 });
  assert.equal(w.onShelf(shop, "bandage"), 2);
  assert.equal(w.submit("ana", "shelf_take", { place: shop, item: "bandage", qty: 2 }).ok, true);
  assert.equal(w.onShelf(shop, "bandage"), 0);
  assert.match(w.submit("ana", "shelf_take", { place: shop, item: "bandage" }).error, /shelf is empty/);
  assert.equal(w.shelfState(shop).taken.bandage, 2);
});
