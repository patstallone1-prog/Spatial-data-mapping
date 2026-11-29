// A menu for every kind of food shop (tools/build_menus.py, rules.json stores.kinds and items):
// each kind its own dishes, every dish cooked by its kitchen and drawn by the dish models, every
// food or drink item carrying how it is served (serve, vessel: the overhaul's contract with the
// serving flow), soups and salads in the bowl; the generic restaurant only where nothing else cooks.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules, storesAt } from "../docs/city/core.mjs";
import { dishForm } from "../docs/city/dish-models.mjs";
import { recipeOf } from "../docs/city/kitchen.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const FOOD = ["cafe", "bakery", "restaurant", "american", "diner", "mexican", "japanese", "chinese", "thai", "vietnamese", "indian", "korean", "italian", "mediterranean", "seafood", "pizza", "ice_cream", "deli", "bar"];
const VESSEL_OF = { plate: "plate", side_plate: "plate", bowl: "bowl", ramen_bowl: "bowl", dessert_bowl: "bowl", mug: "cup", cup: "cup", togo: "cup", highball: "cup", shake: "cup", pint: "cup", wine: "cup", coupe: "cup" };

test("each kind of food shop has its own menu, not one generic list", () => {
  const menus = FOOD.map((k) => R.stores.kinds[k].items.join(","));
  assert.equal(new Set(menus).size, FOOD.length, "no two kinds share a menu");
  const has = (k, ...ds) => ds.forEach((d) => assert.ok(R.stores.kinds[k].items.includes(d), `${k} sells ${d}`));
  has("cafe", "coffee", "tea", "pastry", "sandwich");
  has("mediterranean", "gyro", "kebab_plate", "greek_salad");
  has("seafood", "cioppino", "clam_chowder");
  has("mexican", "burrito", "tacos");
  // A cuisine sells its own soup, not the bistro's.
  for (const k of ["chinese", "thai", "korean", "indian", "mediterranean"]) assert.ok(!R.stores.kinds[k].items.includes("soup"), k);
});

test("every dish on a menu is cooked by its kitchen's recipe and drawn by the dish models", () => {
  for (const k of FOOD) for (const d of R.stores.kinds[k].items) {
    const it = R.items[d];
    assert.ok(it, `${k}: ${d}`);
    if (it.kind !== "prepared_food") continue;
    const rec = recipeOf(R, d);
    assert.ok(rec, `${k}: ${d} has a recipe`);
    const f = dishForm(d, rec);
    assert.ok(f?.form && f.server, `${d} is drawn`);
  }
});

test("every food or drink item says how it is served; what is drawn on a plate or in a bowl says so", () => {
  let n = 0;
  for (const [id, it] of Object.entries(R.items)) {
    if (typeof it !== "object") continue;
    const food = ["prepared_food", "groceries"].includes(it.kind) || ["food", "liquid"].includes(it.material_of);
    if (!food) continue;
    n += 1;
    assert.ok(["pack", "table", "hand"].includes(it.serve), `${id} serve ${it.serve}`);
    assert.ok([null, "plate", "bowl", "cup"].includes(it.vessel), `${id} vessel ${it.vessel}`);
    const rec = recipeOf(R, id);
    if (!rec || it.serve === "pack") continue;
    const f = dishForm(id, rec);
    assert.equal(it.vessel, VESSEL_OF[f.server] ?? null, `${id}: drawn in ${f.server}, served in ${it.vessel}`);
  }
  assert.ok(n > 150, `${n} food and drink items`);
  for (const d of ["soup", "salad", "greek_salad", "cobb_salad", "minestrone", "clam_chowder", "miso_soup"]) assert.equal(R.items[d].vessel, "bowl", d);
  assert.equal(R.items.ice_cream.serve, "hand");
  assert.equal(R.items.deli_coffee.serve, "hand");
  assert.equal(R.items.chips.serve, "pack");
});

test("the generic restaurant is a place's menu only where no other kind there cooks", () => {
  const taqueria = storesAt(R, ["shop:mexican", "use:restaurant"]).map((s) => s.kind);
  assert.deepEqual(taqueria, ["mexican"]);
  assert.deepEqual(storesAt(R, ["use:restaurant"]).map((s) => s.kind), ["restaurant"]);
  assert.deepEqual(storesAt(R, ["shop:restaurant"]).map((s) => s.kind), ["restaurant"]);
});

test("menus are priced to their tier: a counter's dishes cheap, a dining room's dear", () => {
  // (The mean price of a kind's plated and bowled dishes: restaurant-room.mjs restaurantService
  // reads the tier off the menu's own prices.)
  const mean = (k) => { const p = R.stores.kinds[k].items.filter((d) => R.items[d].kind === "prepared_food" && ["plate", "bowl"].includes(R.items[d].vessel)).map((d) => R.items[d].price); return p.reduce((a, b) => a + b, 0) / p.length; };
  assert.ok(mean("pizza") < mean("italian"));
  assert.ok(mean("cafe") < mean("restaurant"));
  assert.ok(mean("seafood") >= R.money(24));
});

test("the menus are written by their tool", () => {
  assert.ok(existsSync(new URL("../tools/build_menus.py", import.meta.url)), "tools/build_menus.py writes the menus and dishes");
});
