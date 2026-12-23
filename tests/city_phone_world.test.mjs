// The phone's asks of the world (docs/city/phone-world.mjs): a taxi call on record, another
// player's listing bought with the money held until the seller says yes (and back to the buyer on
// a no, a withdrawal or no answer), other players' listings in a server's view without anyone's
// account, and money kept by game day for the Finances app.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../docs/city/core.mjs";
import { CityWorld, PLAYER_COMMANDS } from "../docs/city/world.mjs";
import { PHONE_COMMANDS } from "../docs/city/phone-world.mjs";
import { leaks, viewFor } from "../server/city/views.mjs";
import { eligible } from "../server/city/guard.mjs";
import { cardFee } from "../docs/city/wallet.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const NOW = Date.UTC(2026, 10, 9, 18, 0), HOUR = 3_600_000, DAY = 86_400_000;
const AT = { x: 0, z: 0, lon: -122.4368, lat: 37.8003, county: "county:san-francisco" };

function world() {
  const w = new CityWorld(R, { now: NOW, seed: "phone-test" });
  for (const [id, name] of [["ana", "Ana Ruiz"], ["bo", "Bo Chen"]]) {
    assert.equal(w.submit(id, "join", { name, at: AT }).ok, true);
    w.ledger.mint(`player:${id}`, R.money(500), "account_grant", { at: NOW });
  }
  w.players.get("ana").inventory.hammer = 1;
  return w;
}
const list = (w, price = 10) => { const r = w.submit("ana", "list_item", { item: "hammer", channel: "listing", price: R.money(price) }); assert.equal(r.ok, true, r.error); return r.listing.id; };

test("the phone's commands are the world's", () => {
  for (const c of PHONE_COMMANDS) assert.ok(PLAYER_COMMANDS.includes(c), c);
});

test("a taxi call is on record with its fare, the driver writes, and boarding or cancelling ends it", () => {
  const w = world();
  assert.equal(w.submit("ana", "call_taxi", { dest: { name: "Home" } }).ok, false, "a destination is a place");
  const r = w.submit("ana", "call_taxi", { dest: { name: "Home", x: 120, z: 40 }, minutes: 3, km: 1.5 });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.taxi.fare, R.transit.taxi_flag + Math.round(R.transit.taxi_per_km * 1.5));
  assert.ok(w.thread(r.thread)?.msgs.length, "the driver wrote");
  assert.equal(w.submit("ana", "cancel_taxi").ok, true);
  assert.equal(w.players.get("ana").taxi, null);
  assert.equal(w.submit("ana", "cancel_taxi").ok, false);
  w.submit("ana", "call_taxi", { dest: { name: "Home", x: 120, z: 40 }, minutes: 3, km: 1.5 });
  w.step(NOW + 4 * HOUR);
  assert.equal(w.players.get("ana").taxi, null, "a call nobody boarded lapses");
});

test("another player's listing: the money held, the thing handed over on a yes", () => {
  const w = world(), id = list(w);
  assert.equal(w.marketListings("ana").length, 0, "not your own");
  const pub = w.marketListings("bo");
  assert.equal(pub.length, 1);
  assert.equal(pub[0].seller, "Ana Ruiz");
  assert.equal(pub[0].pid, undefined, "no one's id in the public form");
  assert.equal(w.submit("ana", "buy_listing", { listing: id }).ok, false, "not your own");
  const before = { ana: w.ledger.balance("player:ana"), bo: w.ledger.balance("player:bo") };
  const r = w.submit("bo", "buy_listing", { listing: id });
  assert.equal(r.ok, true, r.error);
  assert.equal(w.ledger.balance("player:bo"), before.bo - R.money(10) - cardFee(R, R.money(10)));
  assert.equal(w.submit("bo", "buy_listing", { listing: id }).ok, false, "asked for already");
  const thread = w.thread("npc:market:ana");
  assert.ok(thread.msgs.at(-1).choices.some((c) => c.act.cmd === "accept_buyer"), "the seller is asked in Messages");
  const a = w.submit("ana", "answer", { thread: thread.id, message: thread.msgs.at(-1).id, choice: "yes" });
  assert.equal(a.ok, true, a.error);
  assert.equal(w.players.get("bo").inventory.hammer, 1);
  assert.equal(w.players.get("ana").inventory.hammer, undefined);
  assert.equal(w.ledger.balance("player:ana"), before.ana);
  assert.equal(w.purse(w.players.get("ana")).cash, R.money(10), "sold for cash");
  w.ledger.check();
});

test("the buyer has their money back on a no, a withdrawal, or no answer in two days", () => {
  for (const how of ["decline", "unlist", "wait"]) {
    const w = world(), id = list(w), start = w.ledger.balance("player:bo");
    assert.equal(w.submit("bo", "buy_listing", { listing: id }).ok, true);
    if (how === "decline") assert.equal(w.submit("ana", "decline_buyer", { listing: id }).ok, true);
    if (how === "unlist") assert.equal(w.submit("ana", "unlist", { listing: id }).ok, true);
    if (how === "wait") for (let t = NOW; t <= NOW + 3 * DAY; t += HOUR) w.step(t);
    assert.equal(w.ledger.balance("player:bo"), start, how);
    assert.equal(w.players.get("ana").inventory.hammer, 1, how);
    w.ledger.check();
  }
});

test("too little money: no buying", () => {
  const w = world(), id = list(w, 100);
  w.ledger.transfer("player:bo", "player:ana", w.ledger.balance("player:bo") - R.money(5), { kind: "transfer" });
  const r = w.submit("bo", "buy_listing", { listing: id });
  assert.equal(r.ok, false);
  assert.match(r.error, /not enough/);
});

test("a server's view shows others' listings, without their account, and the page reads them back", () => {
  const w = world(), id = list(w);
  const v = viewFor(w, "bo");
  assert.equal(v.commerce.market.length, 1);
  assert.equal(v.commerce.market[0].id, id);
  assert.equal(JSON.stringify(v.commerce.market).includes("player:ana"), false);
  assert.deepEqual(leaks(v, "bo", w), []);
  const page = CityWorld.fromJSON(R, v);
  assert.equal(page.marketListings("bo")[0].id, id, "the page's world lists them from the view");
  assert.equal(viewFor(w, "ana").commerce.market.length, 0, "your own are not in the market");
});

test("money by day: worth and the day's money in and out by kind, kept through a save", () => {
  const w = world();
  for (let t = NOW; t <= NOW + 2 * DAY; t += HOUR) w.step(t);
  const days = w.players.get("ana").money_days;
  assert.ok(days.length >= 2);
  const first = days[0];
  assert.ok(first.in["Gifts and transfers"] > 0, "the grant came in");
  assert.equal(days.at(-1).net, w.ledger.balance("player:ana") + days.at(-1).owned - days.at(-1).owing);
  const back = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON())));
  assert.deepEqual(back.players.get("ana").money_days, days);
  // At most once a game hour: stepping again within the hour adds nothing.
  const n = days.length;
  w.step(NOW + 2 * DAY + 1000);
  assert.equal(w.players.get("ana").money_days.length, n);
});

test("on a server: a taxi goes to a place in the city, its quote held to a ride's size; a listing is named", () => {
  const canon = { inBounds: (x, z) => Math.abs(x) < 3000 && Math.abs(z) < 3000 };
  const ok = eligible(null, canon, {}, "ana", "call_taxi", { dest: { name: "x".repeat(300), x: 10, z: 20, extra: 1 }, minutes: 900, km: 250 }, AT);
  assert.deepEqual(ok.dest, { name: "x".repeat(80), x: 10, z: 20 });
  assert.equal(ok.minutes, 30);
  assert.equal(ok.km, 60);
  assert.throws(() => eligible(null, canon, {}, "ana", "call_taxi", { dest: { x: 9e6, z: 0 } }, AT), /place in the city/);
  assert.throws(() => eligible(null, canon, {}, "ana", "call_taxi", {}, AT), /place in the city/);
  assert.throws(() => eligible(null, canon, {}, "ana", "buy_listing", { listing: { id: 1 } }, AT), /which listing/);
  assert.equal(eligible(null, canon, {}, "ana", "buy_listing", { listing: "listing:1" }, AT).listing, "listing:1");
});
