// The bag you shop with (docs/city/bags.mjs) and what you have on (docs/city/clothes.mjs), through
// the world's own commands: walk in, pick, try on, pay at one press, or walk out with it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { BAGS, bagKindFor, needsBag, payText } from "../docs/city/bags.mjs";
import { cardFee } from "../docs/city/wallet.mjs";
import { FILLER,GARMENTS, OWN, cameIn, putOn, unpaidWorn } from "../docs/city/clothes.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const T0 = Date.UTC(2026, 10, 9, 18, 0);
const MARINA = { lon: -122.4368, lat: 37.8003, county: "county:san-francisco" };
const grocer = { id: "g1", x: 0, z: 0, name: "Safeway", keys: ["use:retail", "shop:grocery"], area: 900, ...MARINA };
const gap = { id: "c1", x: 0, z: 0, name: "Gap", keys: ["use:retail", "shop:clothing"], area: 400, ...MARINA };

function world() {
  const w = new CityWorld(R, { now: T0, seed: "bags" });
  w.now = T0;
  const go = (command, args = {}) => { const r = w.submit("p", command, args); assert.ok(r.ok, `${command}: ${r.error}`); return r; };
  go("join", { name: "P", at: { x: 0, z: 0, ...MARINA } });
  return { w, go, p: w.players.get("p"), no: (command, args) => { const r = w.submit("p", command, args); assert.ok(!r.ok, `${command} should be refused`); return r.error; } };
}

test("each shop hands you its own bag, and one with nothing to carry hands you none", () => {
  assert.deepEqual(Object.keys(BAGS), ["tote", "paper", "leather"]);
  assert.equal(bagKindFor([{ kind: "grocery", items: [] }]), "tote");
  assert.equal(bagKindFor([{ kind: "clothing", items: [] }]), "paper");
  assert.equal(bagKindFor([{ kind: "shoes", items: [] }]), "leather");
  assert.ok(needsBag(R, [{ kind: "grocery", items: ["milk"] }]));
  assert.ok(!needsBag(R, [{ kind: "cafe", items: Object.keys(R.items).filter((id) => R.items[id].kind === "prepared_food").slice(0, 3) }]));
  assert.equal(payText(4120), "Purchase bag, $41.20");
});

test("what you pick is in the bag, unpaid, until one press pays for all of it", () => {
  const { w, go, p } = world();
  go("bag_on", { place: grocer });
  assert.deepEqual(p.bag, { kind: "tote", items: [], unpaid: 0 });
  go("shelf_take", { place: grocer, item: "milk", qty: 2 });
  go("shelf_take", { place: grocer, item: "bread" });
  assert.equal(p.bag.unpaid, 3);
  assert.deepEqual(p.bag.items[0], { id: "milk", n: 2, price: R.items.milk.price, from: "g1" });
  const bill = w.bagBill(p, grocer), had = w.ledger.balance(p.account);
  assert.equal(bill.price, 2 * R.items.milk.price + R.items.bread.price);
  const r = go("bag_pay", { place: grocer });
  assert.equal(had - w.ledger.balance(p.account), bill.total, "the button's sum is what leaves your account, the card's fee and all");
  assert.equal(bill.total, r.total + cardFee(R, r.total));
  assert.equal(p.bag.unpaid, 0);
  assert.deepEqual(p.bag.items.map((l) => [l.id, l.n, l.from]).sort(), [["bread", 1, null], ["milk", 2, null]]);
  const out = go("bag_leave", { place: grocer });
  assert.deepEqual(out.stolen, []);
  assert.equal(p.bag.kind, "tote", "it goes home with you");
});

test("the bag holds more than a basket would", () => {
  const { go, p } = world();
  go("bag_on", { place: grocer });
  for (const item of ["milk", "bread", "cereal", "chips"]) go("shelf_take", { place: grocer, item, qty: 8 });
  assert.equal(p.bag.unpaid, 32);
});

test("out of the door unpaid: the goods go with you, each marked as the shop's", () => {
  const { w, go, p } = world();
  go("bag_on", { place: grocer });
  go("shelf_take", { place: grocer, item: "razor", qty: 2 });
  const shelf = w.onShelf(grocer, "razor");
  const { stolen } = go("bag_leave", { place: grocer });
  assert.equal(stolen.length, 2);
  assert.equal(p.inventory.razor, 2);
  assert.equal(p.trolley, null);
  assert.equal(w.onShelf(grocer, "razor"), shelf, "they do not go back on the shelf");
  const thing = w._things.get(stolen[0].thing);
  assert.deepEqual(thing.hot, { from: "g1", owner: "business:g1", at: w.now, value: R.items.razor.price, home: false });
  const again = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON())));
  assert.ok(again._things.get(stolen[0].thing).hot, "kept with the world");
});

test("a piece takes the place of what is in its way, and a half left bare is covered", () => {
  let r = putOn(cameIn(), "dress", { id: "dress", paid: false });
  assert.deepEqual(r.off.map((o) => o.id), [OWN.top, OWN.bottom]);
  assert.equal(r.outfit.top, null);
  r = putOn(r.outfit, "top", { id: "t_shirt", paid: false });
  assert.equal(r.outfit.dress, null);
  assert.equal(r.outfit.bottom.id, FILLER.bottom, "plain shorts under a shirt tried on over nothing");
  assert.deepEqual(unpaidWorn(r.outfit), ["t_shirt"]);
  assert.equal(putOn(cameIn(), "coat", { id: "jacket", paid: true }).off.length, 0, "a coat goes over");
});

test("try on, pay, and it is yours; or your own clothes back on", () => {
  const { go, p } = world();
  go("bag_on", { place: gap });
  assert.equal(p.bag.kind, "paper");
  go("try_on", { place: gap, item: "sweater" });
  assert.deepEqual(p.outfit.top, { id: "sweater", paid: false });
  assert.equal(p.outfit.bottom.id, OWN.bottom);
  assert.equal(p.bag.unpaid, 1, "what you have on is on the bill");
  go("wear_own");
  assert.deepEqual(p.outfit, cameIn());
  assert.equal(p.bag.unpaid, 1, "it is in the bag still");
  go("try_on", { place: gap, item: "sweater" });
  assert.equal(p.trolley.lines.sweater, 1, "the one in the bag, not another");
  go("bag_pay", { place: gap });
  assert.deepEqual(p.outfit.top, { id: "sweater", paid: true });
  assert.equal(p.worn.top, "sweater", "the world's own record follows");
});

test("put back on the shelf it is off you; walked out in, it is stolen and stays unpaid", () => {
  const { w, go, p, no } = world();
  go("bag_on", { place: gap });
  go("try_on", { place: gap, item: "dress" });
  assert.equal(p.outfit.top, null);
  go("shelf_return", { place: gap, item: "dress" });
  assert.deepEqual(p.outfit, cameIn());
  go("try_on", { place: gap, item: "dress" });
  assert.match(no("bag_away"), /pay for what is in it/);
  const { stolen } = go("bag_leave", { place: gap });
  assert.equal(stolen.length, 1);
  assert.deepEqual(p.outfit.dress, { id: "dress", paid: false });
  assert.ok(w._things.heldBy(p.account, "dress")[0].hot);
  assert.ok(w.wardrobeOf(p).some((c) => c.id === "own"), "your own clothes are in your inventory");
});

test("everything worn that the rules know is sold somewhere or already in the world", () => {
  for (const id of Object.keys(GARMENTS)) assert.ok(R.items[id], id);
});
