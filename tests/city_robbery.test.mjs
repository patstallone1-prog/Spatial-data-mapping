// Robbery, stolen goods, the places that buy them, and weapons (docs/city/robbery.mjs, arms.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { hitChance, traceOf } from "../docs/city/arms.mjs";
import { answerOf, fenceAt, fencePay } from "../docs/city/robbery.mjs";
import { eligibility } from "../docs/city/resale.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity(), F = R.crime.fences.places;
const world = () => { const w = new CityWorld(R, { now: 1_800_000_000_000 }); w.submit("p1", "join", { name: "Sam" }); const p = w.player("p1"); p.x = 0; p.z = 0; return { w, p, go: (c, a) => w.submit("p1", c, a) }; };
const armed = (w, p, item = "crowbar") => { p.inventory[item] = 1; p.hands = item; };
const who = (id) => ({ id, name: "Ana", x: 1, z: 0 });
const carrier = () => { for (let k = 0; ; k += 1) { const { w, p, go } = world(); armed(w, p); const r = go("rob", { who: who(`n${k}`), answer: { does: "comply" } }); if (r.thing) return { w, p, go, r }; } };

test("by temper: a gun is never fought, the timid give it up or run, and some do each", () => {
  const seen = new Set();
  for (let k = 0; k < 300; k += 1) { const t = { nerve: (k % 10) / 10, temper: ((k * 7) % 10) / 10 }; assert.notEqual(answerOf(R, t, { gun: true, seed: `${k}` }).does, "fight"); seen.add(answerOf(R, t, { seed: `${k}` }).does); }
  assert.deepEqual([...seen].sort(), ["comply", "fight", "flee", "freeze"]);
});
test("robbed: a weapon first; the words, the cash and the crime are one event", () => {
  const { w, p, go } = world(); assert.equal(go("rob", { who: who("a") }).ok, false, "empty hands");
  armed(w, p); const had = w.purse(p).cash, r = go("rob", { who: who("a"), answer: { does: "comply" } }); assert.ok(r.ok, r.error);
  assert.deepEqual(r.emitted.filter((e) => e.kind === "robbery").map((e) => e.stage), ["threat", "comply"]); assert.ok(r.cash > 0); assert.equal(w.purse(p).cash, had + r.cash); assert.equal(r.offence.severity, 5);
  assert.equal(go("rob", { who: who("a"), answer: { does: "comply" } }).cash, 0, "nothing left on them"); const n = go("rob", { who: who("b"), answer: { does: "flee" } }); assert.equal(n.cash, 0); assert.equal(n.emitted.at(-1).stage, "flee");
});
test("a till: the drawer opens and the cash is there, once till it fills again", () => {
  const { w, p, go } = world(); armed(w, p); const at = { place: { id: "s1", x: 1, z: 1 }, answer: { does: "comply" } };
  const r = go("hold_up", at); assert.ok(r.ok, r.error); assert.deepEqual(r.emitted.filter((e) => e.kind === "robbery").map((e) => e.stage), ["threat", "comply", "open_till"]); assert.ok(r.cash >= R.money(120)); assert.equal(r.emitted.at(-1).cash, r.cash);
  assert.equal(go("hold_up", at).empty, true); w.now += 13 * 3_600_000; assert.ok(go("hold_up", at).cash > 0);
  assert.equal(go("hold_up", { place: { id: "s2", x: 1, z: 1 }, answer: { does: "fight" } }).cash, 0);
});
test("stolen goods: no shop takes them, home makes them yours, still no shop takes them", () => {
  const { w, p, go, r } = carrier(), th = w.thingBook().get(r.thing.id); assert.equal(th.hot.home, false); assert.equal(eligibility(R, th, p.account, "listing").ok, false);
  p.home = { room: "room:x", building: "b", x: 0, z: 0 }; w.atHome = () => true; w.homeRoom = () => ({ kg: 0, capacity: 500 }); const s = go("home_store", { item: r.thing.sku }); assert.ok(s.ok, s.error); assert.equal(th.hot.home, true); assert.equal(th.owner, p.account); assert.equal(eligibility(R, th, p.account, "listing").reason, "nobody honest will touch that");
});
test("arrested on the way: it is gone, and the cash with it", () => { const { w, p, r } = carrier(); w.loseAll(p, "arrested"); assert.equal(w.thingBook().get(r.thing.id).at.kind, "gone"); assert.ok(!p.inventory[r.thing.sku]); assert.equal(w.purse(p).cash, 0); });
test("a fence pays 25 to 45% for goods and 10 to 20% for cars, there and nowhere else", () => {
  for (let k = 0; k < 200; k += 1) { const g = fencePay(R, `${k}`), c = fencePay(R, `${k}`, "cars"); assert.ok(g >= 0.25 && g <= 0.45); assert.ok(c >= 0.1 && c <= 0.2); }
  assert.equal(F.length, 4); assert.equal(fenceAt(R, F[2]).id, F[2].id); assert.equal(fenceAt(R, { lat: 37.79, lon: -122.44 }), null);
  const { w, p, go, r } = carrier(); p.lat = 37.79; p.lon = -122.44; assert.equal(go("fence_sell", { fence: F[2].id, thing: r.thing.id }).ok, false); p.lat = F[2].lat; p.lon = F[2].lon; const s = go("fence_sell", { fence: F[2].id, thing: r.thing.id }); assert.ok(s.ok, s.error);
  const share = s.cash / R.items[r.thing.sku].price; assert.ok(share > 0.249 && share < 0.451, `${share}`); assert.equal(go("fence_sell", { fence: F[2].id, thing: r.thing.id }).ok, false);
  go("break_in", { got: "in", what: { kind: "car", id: "v1", name: "a sedan", value: 20000, x: 1, z: 0 } }); const c = go("fence_sell", { fence: F[2].id, car: "v1" }); assert.ok(c.ok, c.error); assert.ok(c.cash >= R.money(2000) && c.cash <= R.money(4000));
});
test("the one robbed buys another, and the shelf is one short", () => {
  const { w, go, r } = carrier(), place = { id: "shop9" }; assert.match(go("rebuy", { id: r.thing.id, place }).error, /not yet/); w.now += 4 * 3_600_000; const before = w.onShelf(place, r.thing.sku), b = go("rebuy", { id: r.thing.id, place }); assert.ok(b.ok, b.error); assert.equal(b.left, before - 1); assert.equal(go("rebuy", { id: r.thing.id, place }).ok, false);
});
test("a pistol is bought at the one counter and written down; a shot is the gravest crime", () => {
  const { w, p, go } = world(); w.ledger.mint(p.account, R.money(2000), "account_grant", { at: w.now }); p.lat = 37.79; p.lon = -122.44; assert.match(go("buy_pistol").error, /gun counter/); Object.assign(p, { lat: R.crime.arms.counter.lat, lon: R.crime.arms.counter.lon });
  const b = go("buy_pistol"); assert.ok(b.ok, b.error); assert.equal(traceOf(w.arms, b.serial).name, "Sam"); assert.equal(go("trace_weapon", { serial: b.serial }).owner.player, "p1"); assert.equal(go("shoot", {}).ok, false, "not in the hand"); p.hands = "pistol";
  const s = go("shoot", { hit: who("a") }); assert.ok(s.ok, s.error); assert.equal(s.offence.severity, 6); assert.ok(s.hurt >= 45); for (let k = 0; k < 14; k += 1) go("shoot", {}); assert.match(go("shoot", {}).error, /reload/); assert.ok(go("reload").ok); assert.ok(go("shoot", {}).ok);
  assert.ok(hitChance(R, 5) > 0.9 && hitChance(R, 60) === 0); const again = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON()))); assert.equal(traceOf(again.arms, b.serial).name, "Sam");
});
test("a pistol goes in a pocket: it is drawn whatever else you have on you, and so is a crowbar beside it", async () => {
  const { carried, pocketable } = await import("../docs/city/inventory.mjs"), { loadCity } = await import("../server/city/http.mjs"), { R: rules } = loadCity();
  assert.ok(pocketable(rules, "pistol")); assert.deepEqual(carried(rules, { pistol: 1, crowbar: 1 }), []); assert.equal(carried(rules, { pistol: 1, brick: 1 }).length, 1);
});
