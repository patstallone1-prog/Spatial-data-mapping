// Clothes tried on in a shop and bought (docs/city/try-on.mjs): what a shop shows and where, and
// what the world's own shopping says has become of what you have on -- paid for, it is yours and
// worn; walked out with unpaid, it is back on its rail.
import assert from "node:assert/strict";
import { placeOf } from "../docs/city/clothes.mjs";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules, storesAt } from "../docs/city/core.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { planStore } from "../docs/city/store-room.mjs";
import { BODY_SLOT, TRY, bodyOf, createTryOn, displayNear, displayPlan, lookWith, offered, partOf, sellsWear, slotsOf, triedFate, wearSpec, wornChanges } from "../docs/city/try-on.mjs";

const RAW = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url)));
const R = loadRules(RAW);
const T0 = Date.UTC(2026, 10, 9, 18, 0);
const MARINA = { lon: -122.4368, lat: 37.8003, county: "county:san-francisco" };
const boutique = { id: "c1", x: 0, z: 0, name: "Chestnut Outfitters", keys: ["use:retail", "shop:clothing"], area: 200, ...MARINA };
const shoeShop = { id: "s1", x: 0, z: 0, name: "Marina Shoes", keys: ["use:retail", "shop:shoes"], area: 120, ...MARINA };
const grocer = { id: "g1", x: 0, z: 0, name: "Marina Grocer", keys: ["use:retail", "shop:grocery"], area: 400, ...MARINA };
const at = (pl) => ({ x: pl.x, z: pl.z, lon: pl.lon, lat: pl.lat, county: pl.county });
//: The avatar creator's catalogue ids (store/avatars/catalogue.json, 2026-12): what a part must be.
const CATALOGUE = {
  male: ["outfit/male_casualsuit01", "outfit/male_casualsuit02", "outfit/male_casualsuit03", "outfit/male_casualsuit04", "outfit/male_casualsuit05", "outfit/male_casualsuit06", "outfit/male_elegantsuit01", "outfit/male_worksuit01"],
  female: ["outfit/female_casualsuit01", "outfit/female_casualsuit02", "outfit/female_elegantsuit01", "outfit/female_sportsuit01"],
  both: ["shoes/shoes01", "shoes/shoes02", "shoes/shoes03", "shoes/shoes04", "shoes/shoes05", "shoes/shoes06", "hat/fedora01"],
};
const figureItems = Object.keys(R.items).filter((id) => R.items[id]?.figure);

test("the rules: every outfit, pair of shoes and the hat of the creator is a thing sold, and worn as things are", () => {
  const parts = { male: new Set(), female: new Set() };
  for (const id of figureItems) {
    const it = R.items[id], w = wearSpec(R, id);
    assert.ok(w, id);
    assert.ok(it.price > 0 && it.kg > 0 && it.name, id);
    assert.equal(it.wear, BODY_SLOT[w.slot], `${id}: worn where the world's use puts it`);
    for (const [body, part] of Object.entries(w.part)) {
      assert.ok(CATALOGUE[body].includes(part) || CATALOGUE.both.includes(part), `${id}: ${part} is in the catalogue for ${body}`);
      assert.ok(part.startsWith(`${w.slot}/`), id);
      assert.ok(!parts[body].has(part), `${part} sold once`); parts[body].add(part);
    }
  }
  for (const body of ["male", "female"]) for (const part of [...CATALOGUE[body], ...CATALOGUE.both]) assert.ok(parts[body].has(part), `${part} is sold for ${body}`);
  // A clothing shop sells them all (and the backpack); a shoe shop the shoes.
  const sold = (pl) => storesAt(R, pl.keys).flatMap((s) => s.items);
  assert.deepEqual(sold(boutique).filter((id) => !R.items[id].figure && !placeOf(id)), ["backpack"], "and the separate pieces of clothes.mjs");
  assert.deepEqual(sold(boutique).filter((id) => R.items[id].figure).sort(), [...figureItems].sort());
  assert.deepEqual(sold(shoeShop), ["sneakers", "boots", "flats", ...[1, 2, 3, 4, 5, 6].map((n) => `wear_shoes_${n}`)]);
  assert.ok(sellsWear(R, boutique.keys) && sellsWear(R, shoeShop.keys) && !sellsWear(R, grocer.keys));
  // The un-modelled clothes are still things (found, carried, resold): only off these shelves.
  for (const id of ["t_shirt", "jeans", "jacket", "sneakers", "boots", "socks", "cap"]) assert.ok(R.items[id], id);
});

test("what is offered is what fits the body", () => {
  const m = offered(R, boutique.keys, "male"), f = offered(R, boutique.keys, "female");
  assert.equal(m.filter((id) => wearSpec(R, id).slot === "outfit").length, 8);
  assert.equal(f.filter((id) => wearSpec(R, id).slot === "outfit").length, 4);
  assert.ok(m.includes("wear_suit") && !f.includes("wear_suit") && f.includes("wear_dress") && !m.includes("wear_dress"));
  assert.equal(offered(R, shoeShop.keys, "female").length, 6);
  assert.deepEqual(offered(R, grocer.keys, "male"), []);
  assert.equal(bodyOf(null), null);
  assert.equal(bodyOf({ avatar: { model: "soldier" } }), null);
  assert.equal(bodyOf({ avatar: null }), "male");
  assert.equal(bodyOf({ avatar: { body: "female" } }), "female");
  const look = { outfit: "#ffffff", team: "#ff7a1a", avatar: { body: "female", outfit: "outfit/female_casualsuit02" } };
  const tried = lookWith(look, { outfit: "outfit/female_elegantsuit01" });
  assert.equal(tried.avatar.outfit, "outfit/female_elegantsuit01");
  assert.equal(look.avatar.outfit, "outfit/female_casualsuit02", "the kept look is not touched");
  assert.equal(partOf(look, "shoes"), "shoes/shoes01");
  assert.equal(partOf({ avatar: null }, "outfit"), "outfit/male_casualsuit01");
});

test("the displays: mannequins by the window, hangers on the rails, the same every visit, nothing in anything else", () => {
  for (const [w, d] of [[7, 12], [5, 8], [9, 16], [4.2, 6]]) for (const body of ["male", "female"]) {
    const plan = planStore({ width: w, depth: d, doorX: 0, name: boutique.name }, "clothing");
    const displays = displayPlan(R, boutique, plan, body);
    assert.deepEqual(displayPlan(R, boutique, plan, body), displays, "the same again");
    assert.ok(displays.length > 0 && displays.length <= TRY.most, `${w}x${d}: ${displays.length}`);
    assert.ok(displays.filter((x) => x.kind === "mannequin").length <= TRY.mannequins);
    const shown = new Set();
    for (const x of displays) {
      // Each stands on a fixture of the plan of its own kind, inside the room, and on no other.
      const role = x.kind === "mannequin" ? "mannequin" : "rail";
      assert.ok(plan.fixtures.some((f) => f.role === role && f.x === x.x && f.z === x.z), `${x.id} on a ${role}`);
      assert.equal(displays.filter((o) => o.x === x.x && o.z === x.z).length, 1);
      assert.ok(Math.abs(x.x) < w / 2 && x.z > 0 && x.z < d);
      assert.ok(slotsOf(x).length > 0);
      for (const slot of slotsOf(x)) for (const id of x.items[slot]) { assert.ok(!shown.has(id), `${id} once`); shown.add(id); assert.equal(wearSpec(R, id).slot, slot); assert.ok(wearSpec(R, id).part[body]); }
      // A hanger faces the aisle, off its wall.
      if (x.kind === "hanger") assert.ok(Math.sin(x.yaw) * x.x < 0, "faces into the shop");
    }
    // Every outfit made for this body can be tried somewhere in the shop.
    const outfits = offered(R, boutique.keys, body).filter((id) => wearSpec(R, id).slot === "outfit");
    for (const id of outfits) assert.ok(shown.has(id), `${id} is shown (${w}x${d}, ${body})`);
    if (displays.some((x) => x.kind === "mannequin")) for (const id of offered(R, boutique.keys, body)) assert.ok(shown.has(id), `${id} is shown`);
  }
  // Another shop shows them in another order.
  const plan = planStore({ width: 7, depth: 12, doorX: 0 }, "clothing");
  const first = (pl) => displayPlan(R, pl, plan, "male").map((x) => Object.values(x.items).flat().join()).join("|");
  assert.notEqual(first(boutique), first({ ...boutique, id: "c2" }));
  // A shoe shop: every pair shown, on its mannequins' feet and on stands.
  const sp = planStore({ width: 6, depth: 10, doorX: 0 }, "shoes"), sd = displayPlan(R, shoeShop, sp, "female");
  assert.equal(sd.flatMap((x) => x.items.shoes).length, 6);
  assert.ok(sd.every((x) => !x.items.outfit.length && (x.kind === "mannequin" || x.kind === "stand")));
  assert.deepEqual(displayPlan(R, grocer, sp, "male"), []);
  // Reach: the nearest within 1.6 m.
  const d0 = sd[0];
  assert.equal(displayNear(sd, d0.x + 0.5, d0.z + 0.5), d0);
  assert.equal(displayNear(sd, d0.x + 40, d0.z), null);
});

function world() {
  const w = new CityWorld(R, { now: T0, seed: "try-on-test" });
  w.submit("ana", "join", { name: "Ana", at: at(boutique) });
  return w;
}
//: The page's side run against a world, as the view runs it: its sends are the world's commands,
//: its figure a list of the looks it was asked to draw.
function page(w, { look = { outfit: "#ffffff", team: "#ff7a1a", avatar: { body: "male", outfit: "outfit/male_casualsuit01", shoes: "shoes/shoes01", hat: "" } } } = {}) {
  const drawn = [], said = [], store = new Map();
  const wardrobe = { look: () => look, show: (l) => drawn.push(l.avatar), keep: (l) => { look = l; drawn.push(l.avatar); }, avatars: async () => { throw new Error("no builder in a test"); } };
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const t = createTryOn({ THREE: null, R, send: async (c, a) => w.submit("ana", c, a), notify: (m) => said.push(m), self: () => w.players.get("ana"), wardrobe, placeArg: (pl) => pl, storage });
  let clock = 1e6;
  const tick = () => { clock += TRY.tick_ms + 1; t.frame(clock); };
  return { t, drawn, said, tick, look: () => look, store };
}
// (triedFate waits out the world's lag by the wall clock: the tests say the time themselves.)
const later = () => Date.now() + TRY.lag_ms + 1;

test("trying on: off the rail into your hands, and on the figure at once; one of a kind at a time", async () => {
  const w = world(), P = page(w), ana = w.players.get("ana");
  await P.t.tryOn(boutique, "wear_suit");
  assert.deepEqual(ana.trolley.lines, { wear_suit: 1 }, "the shop's still: in her hands, unpaid");
  assert.equal(ana.inventory.wear_suit || 0, 0);
  assert.equal(P.drawn.at(-1).outfit, "outfit/male_elegantsuit01", "and on her figure");
  assert.equal(P.look().avatar.outfit, "outfit/male_casualsuit01", "the kept look is her own still");
  assert.match(P.said.at(-1), /suit on .*pay at the till/);
  // Another outfit: the first goes back.
  await P.t.tryOn(boutique, "wear_work");
  assert.deepEqual(ana.trolley.lines, { wear_work: 1 });
  assert.equal(P.drawn.at(-1).outfit, "outfit/male_worksuit01");
  // Shoes with it: two things in two hands.
  await P.t.tryOn(boutique, "wear_shoes_3");
  assert.deepEqual(ana.trolley.lines, { wear_work: 1, wear_shoes_3: 1 });
  assert.deepEqual([P.drawn.at(-1).outfit, P.drawn.at(-1).shoes], ["outfit/male_worksuit01", "shoes/shoes03"]);
  // A third will not go in her hands: said, and nothing changes.
  await P.t.tryOn(boutique, "wear_fedora");
  assert.match(P.said.at(-1), /hands are full/);
  assert.equal(P.drawn.at(-1).hat, "");
  // Put back: in her own again.
  await P.t.putBack("outfit");
  assert.deepEqual(ana.trolley.lines, { wear_shoes_3: 1 });
  assert.equal(P.drawn.at(-1).outfit, "outfit/male_casualsuit01");
  assert.equal(w.onShelf(boutique, "wear_work"), w.onShelf(boutique, "wear_suit"), "back on its rail");
  // Not made for her figure; and not sold here.
  await P.t.tryOn(boutique, "wear_dress");
  assert.match(P.said.at(-1), /not made for your figure/);
  await P.t.tryOn(grocer, "wear_suit");
  assert.match(P.said.at(-1), /not sold here/);
  // The Soldier tries nothing on.
  const S = page(world(), { look: { outfit: "#ffffff", team: "#ff7a1a", avatar: { model: "soldier" } } });
  await S.t.tryOn(boutique, "wear_suit");
  assert.match(S.said.at(-1), /Customize avatar/);
  assert.equal(S.drawn.length, 0);
});

test("paid for at the till it is hers: worn in the world, and the look kept on the device changed", async () => {
  const w = world(), P = page(w), ana = w.players.get("ana");
  w.ledger.mint(ana.account, 50_000_000, "external_trade");
  await P.t.tryOn(boutique, "wear_suit");
  P.tick();
  assert.equal(P.t.state().tried.outfit.item, "wear_suit", "still trying it on");
  const paid = w.submit("ana", "pay_lane", { place: boutique, lane: "staffed" });
  assert.equal(paid.ok, true, paid.error);
  assert.equal(ana.inventory.wear_suit, 1);
  P.tick(); await null; P.tick();
  assert.equal(ana.worn.outfit, "wear_suit", "the world says she wears it");
  assert.equal(P.look().avatar.outfit, "outfit/male_elegantsuit01", "kept");
  assert.equal(P.drawn.at(-1).outfit, "outfit/male_elegantsuit01");
  assert.deepEqual(P.t.state().tried, {});
  assert.ok(P.said.some((m) => /You bought the suit and are wearing it/.test(m)), P.said.join(" / "));
  assert.equal(JSON.parse(P.store.get(TRY.key)).base.outfit, "outfit/male_casualsuit01", "what she wore before is remembered");
  // Taken off (the world's use, as any worn thing): back in her own, which was never lost.
  assert.equal(w.submit("ana", "use", { item: "wear_suit" }).wearing, false);
  P.tick();
  assert.equal(P.look().avatar.outfit, "outfit/male_casualsuit01");
  // Put on again later from what she carries.
  assert.equal(w.submit("ana", "use", { item: "wear_suit" }).wearing, true);
  P.tick();
  assert.equal(P.look().avatar.outfit, "outfit/male_elegantsuit01");
  // Given away or sold: no longer worn.
  delete ana.inventory.wear_suit;
  P.tick();
  assert.equal(P.look().avatar.outfit, "outfit/male_casualsuit01");
});

test("walked out with unpaid: off the figure, back on the rail", async () => {
  const w = world(), P = page(w), ana = w.players.get("ana");
  const before = w.onShelf(boutique, "wear_casual_4");
  await P.t.tryOn(boutique, "wear_casual_4");
  assert.equal(w.onShelf(boutique, "wear_casual_4"), before - 1);
  assert.equal(P.drawn.at(-1).outfit, "outfit/male_casualsuit04");
  assert.equal(w.submit("ana", "trolley_leave", { place: boutique }).returned, 1);
  // (Not at once: the world may not have answered the taking yet.)
  assert.deepEqual(triedFate(P.t.state().tried, ana, Date.now()), []);
  assert.deepEqual(triedFate(P.t.state().tried, ana, later()), [{ slot: "outfit", item: "wear_casual_4", what: "gone" }]);
  const real = Date.now; Date.now = () => real() + TRY.lag_ms + 1;
  try { P.tick(); } finally { Date.now = real; }
  assert.deepEqual(P.t.state().tried, {});
  assert.equal(P.drawn.at(-1).outfit, "outfit/male_casualsuit01", "in her own again");
  assert.equal(P.look().avatar.outfit, "outfit/male_casualsuit01");
  assert.equal(ana.inventory.wear_casual_4 || 0, 0);
  assert.equal(w.onShelf(boutique, "wear_casual_4"), before);
  assert.match(P.said.at(-1), /not paid for/);
});

test("what the world says you wear: only what is yours, made for your body, in its own slot", () => {
  const p = { worn: { outfit: "wear_suit", feet: "wear_shoes_2", head: "helmet" }, inventory: { wear_suit: 1, wear_shoes_2: 1, helmet: 1 } };
  assert.deepEqual(wornChanges(R, {}, p, "male").map((c) => [c.slot, c.item, c.part]), [["outfit", "wear_suit", "outfit/male_elegantsuit01"], ["shoes", "wear_shoes_2", "shoes/shoes02"]]);
  assert.deepEqual(wornChanges(R, { outfit: "wear_suit", feet: "wear_shoes_2" }, p, "male"), []);
  // A woman's figure does not go into the man's suit; the shoes fit both.
  assert.deepEqual(wornChanges(R, {}, p, "female").map((c) => c.item), ["wear_shoes_2"]);
  // No longer carried: taken off.
  assert.deepEqual(wornChanges(R, { outfit: "wear_suit" }, { worn: { outfit: "wear_suit" }, inventory: {} }, "male").map((c) => [c.slot, c.item]), [["outfit", null]]);
});
