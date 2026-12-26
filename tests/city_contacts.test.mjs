// The known faces (docs/city/contacts.mjs, docs/176): what they offer, how they are talked up, who writes
// when, and that a thing is sold in person and paid what was agreed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { askMore, inWords, named, offerOf, sumNear, worthNow } from "../docs/city/contacts.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { setScript } from "../docs/city/npc-script.mjs";
import { CityWorld, PLAYER_COMMANDS } from "../docs/city/world.mjs";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const R = loadRules(json("../docs/city/rules.json")), C = R.contacts, F = R.crime.fences, T0 = Date.UTC(2026, 11, 17, 21, 0), MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const script = json("../docs/city/npc-script.json"); setScript(script);
//: One of the ways he writes that (``event``), whatever the words are this time.
const wrote = (event, text) => assert.ok(script.text.car_buyer.filter((x) => x.event === event).some((x) => x.msgs.every((m) => new RegExp(m.t.split(/\{\w+\}/).map((q) => q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".+"), "i").test(text))), `${event}: ${text}`);
const spot = (id) => { const f = F.places.find((q) => q.id === id); return { x: 0, z: 0, lon: f.lon, lat: f.lat, county: "county:san-francisco" }; };
function world() {
  const w = new CityWorld(R, { now: T0, seed: "contacts" }); w.submit("me", "join", { name: "Sam Lee", at: { ...spot("fence:park"), lon: -122.4346, lat: 37.8003 } }); w.step(T0 + 1000);
  const p = w.player("me"), go = (c, a = {}) => w.submit("me", c, a), to = (id) => { const s = spot(id); p.lon = s.lon; p.lat = s.lat; };
  const car = (value = 12_000, id = "v1") => { (p.hotcars ||= []).push({ id, plate: "7ABC123", name: "a sedan", value, at: w.now }); };
  const thing = (sku = "watch") => { const th = w.thingBook().make(sku, { owner: "npc:x", at: { kind: "held", holder: p.account }, t: w.now }); th.hot = { from: "person:x", owner: "npc:x", at: w.now, value: 1, home: false }; p.inventory[sku] = (p.inventory[sku] || 0) + 1; return th; };
  const box = (kind) => w.inbox("me").tabs.npc.find((t) => t.kind === kind), run = (ms, every = 5 * MIN) => { for (const end = w.now + ms; w.now < end;) w.step(Math.min(end, w.now + every)); };
  const pick = (kind, id) => { const t = box(kind), m = [...t.msgs].reverse().find((x) => x.choices && !x.expired && !("me" in x.answered)); assert.ok(m, `nothing to answer from ${kind}`); return go("answer", { thread: t.id, message: m.id, choice: id }); };
  return { w, p, go, to, car, thing, box, run, pick, cash: () => w.purse(p).cash };
}

test("an offer: a sum that can be said, inside the share a fence pays, less for dents, more for trust", () => {
  const [lo, hi] = F.cars, at = (more) => offerOf(R, { kind: "cars", face: "mateo", id: "v1", worth: 20_000, ...more });
  const whole = at({}), dented = at({ condition: 50 }), trusted = at({ trust: 6 }), wanted = at({ wanted: true });
  for (const o of [whole, dented, trusted, wanted]) { assert.ok(C.sums.cars.includes(o.units) && C.sums.cars.includes(o.top)); assert.ok(o.units <= o.top); }
  assert.ok(whole.units >= 20_000 * lo && whole.top <= 20_000 * hi); assert.ok(dented.top < whole.top); assert.ok(trusted.top >= whole.top); assert.ok(wanted.units >= whole.units);
  assert.equal(worthNow(R, 100, 100), 100); assert.ok(worthNow(R, 100, 0) > 0); assert.equal(sumNear(R, "goods", 43), 45); assert.equal(inWords(R, 12000), R.fmt(R.money(12000)).slice(0, -3));
  assert.deepEqual(["a sedan", "a suv", "Headphones", "Earrings"].map(named), ["a sedan", "an suv", "some headphones", "some earrings"]);
});
test("asked for more: up, then no further, then they walk", () => {
  const o = { units: 1000, top: 2000, raises: 1, holds: 1 };
  assert.equal(askMore(R, o, "cars"), "raise"); assert.ok(o.units > 1000 && o.units <= 2000); assert.equal(askMore(R, o, "cars"), "hold"); assert.equal(askMore(R, o, "cars"), "walk");
});
test("the faces: each has a place, a voice of their own and something they buy; the commands are the world's", () => {
  const P = Object.values(C.people); assert.equal(new Set(P.map((q) => q.voice)).size, P.length); assert.equal(new Set(P.map((q) => q.fence)).size, F.places.length);
  for (const q of P) { assert.ok(F.places.some((f) => f.id === q.fence)); assert.ok(C.sums[q.buys]); assert.match(q.resident, /^npc:/); }
  for (const c of ["fence_quote", "fence_more", "take_till", "heat"]) assert.ok(PLAYER_COMMANDS.includes(c), c);
});
test("in person: quoted, talked up, paid exactly what was said, and only where they are", () => {
  const k = world(), th = k.thing(); k.to("fence:park");
  const q = k.go("fence_quote", { fence: "fence:park", thing: th.id }); assert.ok(q.ok, q.error); assert.equal(q.face, "fiona"); assert.equal(q.does, "quote");
  const more = k.go("fence_more", { fence: "fence:park", thing: th.id }); assert.ok(["raise", "hold"].includes(more.does)); assert.ok(more.units >= q.units);
  k.to("fence:lane"); assert.equal(k.go("fence_sell", { fence: "fence:park", thing: th.id }).ok, false, "not from somewhere else"); k.to("fence:park");
  const had = k.cash(), s = k.go("fence_sell", { fence: "fence:park", thing: th.id }); assert.ok(s.ok, s.error); assert.equal(k.cash() - had, R.money(more.units)); assert.equal(s.units, more.units); assert.equal(k.p.trade.known.fiona.deals, 1);
});
test("a car is Mateo's business: a shed says so, and he has your number", () => {
  const k = world(); k.car(); k.to("fence:pier-1"); const q = k.go("fence_quote", { fence: "fence:pier-1", car: "v1" }); assert.equal(q.does, "wrong_kind"); assert.equal(q.other, "mateo"); assert.equal(q.face, "jack");
  k.run(12 * MIN, MIN); assert.ok(k.box("car_buyer"), "he writes soon after");
});
test("word gets round: he writes once, with a price; talked up by message, a place and a time; paid there", () => {
  const k = world(); k.car(); k.run(20 * MIN); assert.equal(k.box("car_buyer"), undefined, "not at once"); k.run(20 * MIN);
  const t = k.box("car_buyer"); assert.equal(t.name, "Mateo Ramirez"); assert.equal(t.waiting, true); assert.match(t.msgs.map((m) => m.text).join(" "), /₡[\d,]+/); const n = t.msgs.length;
  k.run(5 * HOUR); assert.equal(k.box("car_buyer").msgs.length, n, "and waits for his answer");
  assert.ok(k.pick("car_buyer", "more").ok); assert.ok(k.pick("car_buyer", "yes").ok); const d = k.p.trade.deal; assert.ok(C.meets.includes(d.fence)); assert.ok(d.at > k.w.now && d.until > d.at);
  assert.equal(k.box("car_buyer").msgs.at(-2).from, "me"); assert.equal(k.w.tradeTodo("me").length, 1);
  k.run(d.at - k.w.now + 2 * MIN); assert.equal(k.p.trade.deal.here, true, "he says he is there"); assert.equal(k.w.faceAt("me", d.fence), "mateo"); if (d.fence !== "fence:lane") assert.equal(k.w.faceAt("me", "fence:lane"), null, "and not in two places");
  k.to(d.fence); const q = k.go("fence_quote", { fence: d.fence, car: "v1" }); assert.equal(q.does, "agreed"); assert.equal(q.units, d.units); const had = k.cash(), s = k.go("fence_sell", { fence: d.fence, car: "v1" }); assert.ok(s.ok, s.error); assert.equal(k.cash() - had, R.money(d.units)); assert.equal(k.p.trade.deal, null);
});
test("crashed on the way: he looks it over and it is worth less", () => {
  const k = world(); k.car(20_000); k.run(40 * MIN); k.pick("car_buyer", "yes"); const d = { ...k.p.trade.deal };
  k.p.hotcars[0].condition = 100; k.go("collision", { kind: "hit_vehicle", speed: 14, car: "v1", vehicle: { id: "other", x: 0, z: 0 } }); assert.ok(k.p.hotcars[0].condition < 90, `${k.p.hotcars[0].condition}`);
  k.run(d.at - k.w.now + MIN); k.to(d.fence); const q = k.go("fence_quote", { fence: d.fence, car: "v1" }); assert.equal(q.does, "quote_damaged"); assert.ok(q.units < d.units, `${q.units} under ${d.units}`);
});
test("not turned up: told once, and nothing more from him for a day; caught with it: called off", () => {
  const k = world(); k.car(); k.run(40 * MIN); k.pick("car_buyer", "yes"); k.run(5 * HOUR); assert.equal(k.p.trade.deal, null); assert.equal(k.p.trade.known.mateo.missed, 1); const n = k.box("car_buyer").msgs.length; k.car(9000, "v2"); k.run(10 * HOUR); assert.equal(k.box("car_buyer").msgs.length, n);
  const b = world(); b.car(); b.run(40 * MIN); b.pick("car_buyer", "yes"); b.p.hotcars = []; b.run(10 * MIN); assert.equal(b.p.trade.deal, null); wrote("lost", b.box("car_buyer").msgs.at(-1).text);
});
test("the police after you: nobody writes with an offer, and he waits till you have lost them", () => {
  const k = world(); k.car(); k.go("heat", { on: true }); k.run(3 * HOUR); assert.equal(k.box("car_buyer"), undefined); k.go("heat", { on: false }); k.run(20 * MIN); assert.ok(k.box("car_buyer"));
  k.pick("car_buyer", "yes"); const d = k.p.trade.deal; k.run(d.at - k.w.now + MIN); k.go("heat", { on: true }); const before = d.until; k.run(4 * HOUR); assert.ok(k.p.trade.deal && k.p.trade.deal.until > before); wrote("heat", k.box("car_buyer").msgs.map((m) => m.text).join(" "));
});
test("something stolen on you: Fiona writes; and once dealt with, she asks for things, one a day at most", () => {
  const k = world(), th = k.thing(); k.run(40 * MIN); assert.equal(k.box("goods_buyer").name, "Fiona Kim"); assert.ok(k.pick("goods_buyer", "yes").ok); assert.equal(k.p.trade.deal.fence, "fence:park"); k.to("fence:park"); assert.ok(k.go("fence_sell", { fence: "fence:park", thing: th.id }).ok);
  const asks = () => k.box("goods_buyer").msgs.filter((m) => m.choices?.some((c) => c.id === "find")).length; assert.equal(asks(), 0); k.p.lat = 37.8003; k.run(2 * DAY, 20 * MIN); assert.equal(asks(), 1, "unanswered, no more");
  assert.ok(k.pick("goods_buyer", "find").ok); const want = k.p.trade.want.fiona.what; const w2 = k.thing(want); k.to("fence:park"); const q = k.go("fence_quote", { fence: "fence:park", thing: w2.id }); assert.ok(q.units >= R.items[want].price / R.money(1) * F.goods[0]);
});
test("never by post: a message settles a place and a time, and moves nothing", () => {
  const k = world(), th = k.thing(), had = k.cash(); k.run(40 * MIN); k.pick("goods_buyer", "yes"); assert.equal(k.cash(), had); assert.equal(th.at.kind, "held"); assert.equal(k.p.inventory.watch, 1);
});
test("one at a time: a car and a watch on you at once are two messages, some minutes apart", () => {
  const k = world(); k.car(); k.thing(); const seen = []; for (let i = 0; i < 120; i += 1) { k.w.step(k.w.now + MIN); for (const kind of ["car_buyer", "goods_buyer"]) if (k.box(kind) && !seen.some((q) => q[0] === kind)) seen.push([kind, k.w.now]); }
  assert.equal(seen.length, 2); assert.ok(seen[1][1] - seen[0][1] >= R.messages.who_writes.gap_min * MIN);
});
test("what was agreed is kept with the world", () => {
  const k = world(); k.car(); k.run(40 * MIN); k.pick("car_buyer", "yes"); const again = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(k.w.toJSON()))); assert.deepEqual(again.player("me").trade.deal, k.p.trade.deal);
});
test("a till's money lies in the open drawer until it is taken, and not for ever", () => {
  const k = world(); k.p.inventory.crowbar = 1; k.p.hands = "crowbar"; const hold = (id) => k.go("hold_up", { place: { id, x: 0, z: 0 }, till: { x: 0, z: 0 }, answer: { does: "comply" }, leave: true }), had = k.cash(), r = hold("s1"); assert.ok(r.ok, r.error); assert.ok(r.there > 0); assert.equal(k.cash(), had);
  assert.equal(k.go("take_till", { place: { id: "s2" } }).ok, false); const t = k.go("take_till", { place: { id: "s1", x: 0, z: 0 } }); assert.ok(t.ok, t.error); assert.equal(k.cash() - had, r.there); assert.equal(k.go("take_till", { place: { id: "s1", x: 0, z: 0 } }).ok, false, "once");
  hold("s3"); k.run(HOUR); assert.equal(k.go("take_till", { place: { id: "s3", x: 0, z: 0 } }).ok, false, "shut again");
});
test("stood in front of her, she has no need to write", () => { const k = world(); k.thing(); k.to("fence:park"); k.run(2 * HOUR); assert.equal(k.box("goods_buyer"), undefined); k.p.lat = 37.8003; k.run(20 * MIN); assert.ok(k.box("goods_buyer")); });
