// A restaurant's look goes with what it serves (restaurant-scene.mjs): coloured walls, a wainscot,
// pictures only on clear wall.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ART, RESTAURANT_LOOKS, artSpots, restaurantLook, restaurantScene } from "../docs/city/restaurant-scene.mjs";

const grey = (c) => { const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255; return Math.max(r, g, b) - Math.min(r, g, b) < 18; };

test("a place is read from its name and kind, and no look's walls are grey", () => {
  assert.equal(restaurantLook("The Good Life Pizza").look, "pizza");
  assert.equal(restaurantLook("Marina Sushi Bar").look, "japanese");
  assert.equal(restaurantLook("Tacolicious").look, "mexican");
  assert.equal(restaurantLook("Peet's Coffee").look, "cafe");
  assert.equal(restaurantLook("Noah's Bagels").look, "bakery");
  assert.equal(restaurantLook("Isa", "", "dining").look, "fine");
  assert.equal(restaurantLook("Somewhere", "", "casual").look, "plain");
  for (const [key, list] of Object.entries(RESTAURANT_LOOKS)) for (const L of list) {
    assert.ok(!grey(L.wall) || key === "japanese", `${key}: wall ${L.wall.toString(16)}`);
    assert.notEqual(L.wall, L.wainscot);
    assert.ok(L.art.length >= 3);
  }
  // Two of a kind on one street are not the same room.
  assert.notEqual(restaurantLook("A Pizza", "", "casual", 0).wall, restaurantLook("B Pizza", "", "casual", 1).wall);
});

test("pictures hang only where the wall is clear", () => {
  assert.deepEqual(artSpots(1.2, []), [], "too short a wall");
  const one = artSpots(3, []);
  assert.equal(one.length, 1); assert.ok(Math.abs(one[0][0] - 1.5) < 1e-9);
  // A window through the picture's height takes its stretch; a fridge against the wall takes its own.
  const spots = artSpots(10, [[2, 4.5, 0.9, 2.4]], [[7.5, 9.5]]);
  for (const [u, w] of spots) { assert.ok(u + w / 2 < 1.9 || (u - w / 2 > 4.6 && u + w / 2 < 7.4), `at ${u}`); assert.ok(w <= ART.most_w); }
  assert.ok(spots.length >= 1);
  // A low opening (a hatch under the pictures) does not.
  assert.equal(artSpots(4, [[1, 3, 0, 0.9]]).length, 1);
});

test("the room is built with its look: wall, wainscot and pictures drawn", async () => {
  const T = await import("../docs/vendor/three-0.160.0/three.module.min.js");
  const ctx = new Proxy({}, { get: (t, k) => (k === "measureText" ? () => ({ width: 10 }) : typeof k === "string" ? () => {} : undefined), set: () => true });
  const doc = { createElement: () => ({ getContext: () => ctx, width: 0, height: 0 }) };
  const plan = { ring: [[-4, 0], [4, 0], [4, 10], [-4, 10], [-4, 0]], windows: [], doorX: 0, depth: 10, counterZ: 7, fixtures: [], seats: [], service: { style: "casual", kind: "pizza" } };
  const look = restaurantLook("The Good Life Pizza", "", "casual", 3);
  let built = null;
  try { built = restaurantScene(T, plan, { doc, name: "The Good Life Pizza", finish: look }); } catch (error) { assert.fail(`restaurantScene: ${error.stack.split("\\n").slice(0, 3).join(" | ")}`); }
  assert.ok(built);
  const colours = []; built.traverse((o) => { const m = o.material; if (m?.color) colours.push(m.color.getHex()); });
  assert.ok(colours.includes(look.wall), "the wall's colour");
  assert.ok(colours.includes(look.wainscot), "the wainscot");
  assert.ok(look.art.some((c) => colours.includes(c)), "a picture");
  assert.ok(!colours.includes(0xe4dccc), "no cream default wall");
});

test("each place has one chair, one table and one booth, and places differ (owner, 12-06)", async () => {
  const { furnitureSet, FURNITURE_KINDS } = await import("../docs/city/restaurant-scene.mjs");
  for (const tier of ["counter", "casual", "dining"]) {
    const sets = new Set();
    for (let n = 0; n < 40; n += 1) {
      const f = furnitureSet(n, tier);
      assert.deepEqual(furnitureSet(n, tier), f, "the same place is always fitted out the same");
      assert.ok(FURNITURE_KINDS.chair[tier].includes(f.chair) && FURNITURE_KINDS.table[tier].includes(f.table) && FURNITURE_KINDS.booth[tier].includes(f.booth));
      sets.add(JSON.stringify(f));
    }
    assert.ok(sets.size >= 4, `${tier}: ${sets.size} fit-outs over 40 places`);
  }
  assert.deepEqual(restaurantLook("A Pizza", "", "casual", 5).furniture, furnitureSet(5, "casual"));
  // The counter places' red moulded bench on a chrome frame is gone: booths are grained wood, padded.
  const src = (await import("node:fs")).readFileSync(new URL("../docs/city/restaurant-scene.mjs", import.meta.url), "utf8");
  const booth = src.slice(src.indexOf("function boothSide("), src.indexOf("function appliance("));
  assert.ok(!/plastic|chrome/.test(booth) && /frameWood/.test(booth) && /pad\(/.test(booth));
});
